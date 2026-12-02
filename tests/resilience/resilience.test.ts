import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { closeTestDatabases, createTestApp } from '../support/fakes';

/** Cenários da spec §12 ("Testes de resiliência"). */
describe('Resiliência', () => {
  let dir: string;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'isabela-'));
  });
  afterEach(async () => {
    await closeTestDatabases();
    rmSync(dir, { recursive: true, force: true });
  });

  it('1–5 e 10: roda sem internet, Supabase, IA, Telegram e WhatsApp (nenhuma credencial)', async () => {
    const { services } = await createTestApp({ env: {} });
    expect(services.config.mode).toBe('local');
    const statuses = services.integrations.list();
    expect(statuses.every((s) => s.status.state === 'disabled')).toBe(true);

    const t = await services.tasks.create({ title: 'Tudo local', plannedDate: '2026-12-01', estimatedMinutes: 30 });
    await services.timer.start(t.id);
    await services.tasks.complete(t.id);
    expect((await services.assistant.generate()).sources).toEqual(['local']);
    expect(await services.reports.build('day')).toBeDefined();
    expect((await services.integrations.syncNow()).state).toBe('disabled');
    expect((await services.integrations.sendTestMessage()).ok).toBe(false);
  });

  it('integrações configuradas, mas inalcançáveis, não derrubam o app', async () => {
    const { services } = await createTestApp({
      env: {
        APP_MODE: 'production',
        ENABLE_EXTERNAL_AI: 'true',
        AI_PROXY_URL: 'http://127.0.0.1:9/assistant',
        ENABLE_TELEGRAM: 'true',
        TELEGRAM_PROXY_URL: 'http://127.0.0.1:9/telegram',
        ENABLE_SUPABASE: 'true',
        SUPABASE_URL: 'http://127.0.0.1:9',
        SUPABASE_ANON_KEY: 'anon',
      },
    });
    await services.tasks.create({ title: 'Atrasada', plannedDate: '2026-11-30', estimatedMinutes: 30 });
    const result = await services.assistant.generate();
    expect(result.sources).toEqual(['local']);
    expect(result.suggestions.length).toBeGreaterThan(0);
    const msg = await services.integrations.sendTestMessage();
    expect(msg.ok).toBe(false);
    const sync = await services.integrations.syncNow();
    expect(['disabled', 'error', 'pending', 'offline']).toContain(sync.state);
  });

  it('6: sem permissão de notificações tudo continua funcionando', async () => {
    const { services, notifications } = await createTestApp();
    notifications.permission = 'denied';
    const t = await services.tasks.create({ title: 'Com horário', plannedDate: '2026-12-01', startTime: '15:00', estimatedMinutes: 30 });
    expect(notifications.scheduled.size).toBe(0);
    expect((await services.notifications.syncTask(t)).skippedReason).toMatch(/permissão/);
    await services.tasks.complete(t.id);
    expect((await services.tasks.get(t.id))?.status).toBe('completed');
  });

  it('provider de notificação com falha não impede criar ou editar tarefas', async () => {
    const { services, notifications } = await createTestApp();
    notifications.fail = true;
    const t = await services.tasks.create({ title: 'X', plannedDate: '2026-12-01', startTime: '15:00', estimatedMinutes: 30 });
    await services.tasks.update(t.id, { ...services.tasks.toInput(t), title: 'Y' });
    expect((await services.tasks.get(t.id))?.title).toBe('Y');
    const recent = await services.notifications.recent();
    expect(recent.some((n) => n.status === 'failed')).toBe(true);
  });

  it('agenda lembretes, início e atraso; cancela ao concluir', async () => {
    const { services, notifications } = await createTestApp();
    const t = await services.tasks.create({ title: 'Reunião', plannedDate: '2026-12-01', startTime: '15:00', estimatedMinutes: 30 });
    expect(notifications.scheduled.size).toBe(3);
    await services.tasks.reschedule(t.id, '2026-12-02', '10:00');
    expect(notifications.scheduled.size).toBe(3); // cancelou os antigos e criou novos
    await services.tasks.complete(t.id);
    expect(notifications.scheduled.size).toBe(0);
    await services.notifications.syncReviews();
    expect(notifications.scheduled.size).toBe(2); // revisão diária e semanal
  });

  it('7: banco local vazio (sem perfil) não quebra as consultas', async () => {
    const { services } = await createTestApp({ onboard: false });
    expect(await services.dashboard.today()).toBeNull();
    expect(await services.tasks.listOpen()).toEqual([]);
    expect(await services.goals.list()).toEqual([]);
    expect(await services.timer.getActive()).toBeNull();
  });

  it('8–9: app fechado / aparelho reiniciado durante o cronômetro mantém o tempo correto', async () => {
    const dbPath = join(dir, 'app.db');
    const first = await createTestApp({ dbPath });
    const t = await first.services.tasks.create({ title: 'Longa', plannedDate: '2026-12-01', estimatedMinutes: 120 });
    await first.services.timer.start(t.id);
    first.clock.advanceMinutes(10);
    await first.services.ctx.uow.repos.users.getCurrent(); // nenhuma ação de pausa: simula fechamento forçado
    // "Reinicia": nova conexão, novos serviços, nenhum estado em memória herdado.
    const second = await createTestApp({ dbPath, onboard: false, now: '2026-12-01T12:45:00.000Z' });
    const active = await second.services.timer.getActive();
    expect(active?.task?.id).toBe(t.id);
    expect(active?.elapsedSeconds).toBe(45 * 60);
    await second.services.timer.pause();
    second.clock.advanceMinutes(30);
    expect((await second.services.timer.getTaskTime(t.id)).totalSeconds).toBe(45 * 60);
  });

  it('dados persistem entre execuções (tarefas sobrevivem ao encerramento)', async () => {
    const dbPath = join(dir, 'app.db');
    const first = await createTestApp({ dbPath });
    await first.services.tasks.create({ title: 'Persistente', plannedDate: '2026-12-01' });
    const second = await createTestApp({ dbPath, onboard: false });
    expect((await second.services.tasks.listForDay('2026-12-01')).planned.map((x) => x.title)).toEqual(['Persistente']);
  });

  it('11: alterações feitas offline ficam na fila de sincronização', async () => {
    const { services } = await createTestApp();
    const before = await services.integrations.pendingChanges();
    await services.tasks.create({ title: 'Offline', plannedDate: '2026-12-01' });
    expect(await services.integrations.pendingChanges()).toBeGreaterThan(before);
  });

  it('backup: exporta, apaga e restaura sem perder histórico nem sessões', async () => {
    const { services, clock } = await createTestApp();
    const t = await services.tasks.create({ title: 'Importante', plannedDate: '2026-12-01', estimatedMinutes: 30 });
    await services.timer.start(t.id);
    clock.advanceMinutes(15);
    await services.tasks.complete(t.id);
    const backup = await services.backup.export(clock.now().toISOString());

    await services.backup.deleteAll();
    expect(await services.profile.getProfile()).toBeNull();

    await services.backup.restore(JSON.stringify(backup));
    expect((await services.profile.getProfile())?.name).toBe('Isabela');
    expect((await services.timer.getTaskTime(t.id)).totalSeconds).toBe(900);
    expect((await services.tasks.getDetails(t.id)).history.map((h) => h.eventType)).toContain('completed');

    await expect(services.backup.restore('{"format":"outro"}')).rejects.toThrow(/inválido/);
    expect((await services.profile.getProfile())?.name).toBe('Isabela'); // nada foi apagado
  });
});
