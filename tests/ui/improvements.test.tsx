import { render } from '@testing-library/react-native';
import { Stack } from 'expo-router';
import { fireEvent, renderRouter, screen, waitFor } from 'expo-router/testing-library';
import { Alert, StyleSheet } from 'react-native';

import Relatorios from '@/app/(tabs)/relatorios';
import GoalDetails from '@/app/goal/[id]';
import ReportTasks from '@/app/report/tasks';
import Appearance from '@/app/settings/appearance';
import Settings from '@/app/settings/index';
import type { Services } from '@/bootstrap/services';
import { checkThemeContrast, DEFAULT_THEME_COLORS } from '@/domain/appearance/theme';
import { ServicesProvider } from '@/presentation/AppProvider';
import { Button } from '@/presentation/components/ui/primitives';
import { tabBarMetrics } from '@/presentation/layout/tabBar';
import { useThemeStore } from '@/presentation/theme/theme';
import { colors } from '@/presentation/theme/tokens';

import { createTestApp } from '../support/fakes';

function routes(services: Services, screens: Record<string, React.ComponentType>) {
  return {
    _layout: () => (
      <ServicesProvider services={services}>
        <Stack screenOptions={{ headerShown: false }} />
      </ServicesProvider>
    ),
    ...screens,
  };
}

beforeEach(() => {
  jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
  useThemeStore.getState().apply({});
});

describe('Barra de navegação inferior', () => {
  it('soma o inset real do Android (botões ou gestos) em vez de altura fixa', () => {
    const buttons = tabBarMetrics(48); // navegação por 3 botões
    const gestures = tabBarMetrics(16); // barra de gestos
    const none = tabBarMetrics(0);
    expect(buttons.paddingBottom).toBe(48);
    expect(buttons.height - buttons.paddingBottom).toBe(none.height - none.paddingBottom); // área útil constante
    expect(gestures.height).toBeLessThan(buttons.height);
    expect(none.paddingBottom).toBeGreaterThan(0); // folga mínima mesmo sem inset
    expect(tabBarMetrics(Number.NaN).paddingBottom).toBe(none.paddingBottom);
  });
});

describe('Relatórios', () => {
  it('cards de concluídas e pendentes são clicáveis e a lista bate com o número', async () => {
    const { services } = await createTestApp();
    const a = await services.tasks.create({ title: 'Ler capítulo', plannedDate: '2026-12-01' });
    await services.tasks.create({ title: 'Meditar', plannedDate: '2026-12-02' });
    await services.tasks.create({ title: 'Planejar', plannedDate: '2026-12-03' });
    await services.tasks.complete(a.id);
    await renderRouter(routes(services, { index: Relatorios, 'report/tasks': ReportTasks }));

    await fireEvent.press(await screen.findByRole('button', { name: 'Pendentes: 2' }));
    expect(await screen.findByText('2 tarefa(s) planejada(s) para o período e ainda não concluída(s)')).toBeTruthy();
    expect(screen.getByText('Meditar')).toBeTruthy();
    expect(screen.getByText('Planejar')).toBeTruthy();
    expect(screen.queryByText('Ler capítulo')).toBeNull();
    await fireEvent.press(screen.getByLabelText('Voltar aos relatórios'));

    await fireEvent.press(await screen.findByRole('button', { name: 'Concluídas: 1' }));
    expect(await screen.findByText('1 tarefa(s) concluída(s) no período')).toBeTruthy();
    expect(screen.getByText('Ler capítulo')).toBeTruthy();
    expect(screen.getByText(/Concluída em/)).toBeTruthy();
  });
});

describe('Metas — vincular tarefas', () => {
  it('pesquisa conforme digita, mostra todas as elegíveis e a numeração das ocorrências', async () => {
    const { services } = await createTestApp();
    for (let i = 0; i < 25; i++) await services.tasks.create({ title: `Tarefa ${i}` });
    await services.tasks.create({
      title: 'Estudar japonês', plannedDate: '2026-12-01',
      recurrence: { freq: 'weekly', interval: 1, byWeekday: [2], until: '2026-12-15' },
    });
    const goal = await services.goals.create({ title: 'Japonês', steps: ['Rotina'] });
    await renderRouter(routes(services, { index: () => null, 'goal/[id]': GoalDetails }), { initialUrl: `/goal/${goal.id}` });

    await fireEvent.press(await screen.findByLabelText('Vincular existente'));
    expect(await screen.findByText('28 tarefa(s) disponível(is)')).toBeTruthy();

    await fireEvent.changeText(screen.getByLabelText('Pesquisar tarefa'), 'JAPONES');
    expect(await screen.findByText('3 tarefa(s) disponível(is)')).toBeTruthy();
    expect(screen.getByText('1/3')).toBeTruthy();
    expect(screen.getByText('3/3')).toBeTruthy();

    await fireEvent.changeText(screen.getByLabelText('Pesquisar tarefa'), 'nada disso');
    expect(await screen.findByText('Nenhuma tarefa encontrada para “nada disso”.')).toBeTruthy();

    await fireEvent.changeText(screen.getByLabelText('Pesquisar tarefa'), 'japon');
    await fireEvent.press(await screen.findByLabelText('Vincular Estudar japonês, ocorrência 2/3'));
    await waitFor(async () => expect((await services.goals.get(goal.id)).steps[0]!.tasks).toHaveLength(1));
    expect(await screen.findByText('2 tarefa(s) disponível(is)')).toBeTruthy();
  });

  it('o título longo pode quebrar linha e a numeração fica ao lado, sem largura fixa', async () => {
    const { services } = await createTestApp();
    const long = 'Preparação para o Working Holiday no Japão com documentos e planejamento financeiro detalhado';
    const t = await services.tasks.create({ title: long, plannedDate: '2026-12-01', recurrence: { freq: 'weekly', interval: 1, byWeekday: [2], until: '2026-12-08' } });
    const goal = await services.goals.create({ title: 'Viagem', steps: ['Docs'] });
    await services.goals.linkTask((await services.goals.get(goal.id)).steps[0]!.id, t.id);
    await renderRouter(routes(services, { index: () => null, 'goal/[id]': GoalDetails }), { initialUrl: `/goal/${goal.id}` });
    const title = await screen.findByText(long);
    const style = StyleSheet.flatten(title.props.style);
    expect(style.flexShrink).toBe(1);
    expect(title.props.numberOfLines).toBe(2);
    expect(style.width).toBeUndefined();
    expect(screen.getByText('1/2')).toBeTruthy();
  });
});

describe('Configurações', () => {
  it('o toggle de lembretes muda na hora e persiste, mesmo tocando várias vezes', async () => {
    const { services } = await createTestApp();
    const resync = jest.spyOn(services.notifications, 'requestResync').mockImplementation(() => new Promise(() => {})); // nunca termina
    await renderRouter(routes(services, { index: Settings }));
    const toggle = await screen.findByLabelText('Ativar lembretes');
    expect(toggle.props.accessibilityState.checked).toBe(true);

    await fireEvent.press(toggle);
    // mudança visual imediata, sem esperar o reagendamento (que aqui nunca termina)
    expect(screen.getByLabelText('Ativar lembretes').props.accessibilityState.checked).toBe(false);
    await fireEvent.press(screen.getByLabelText('Ativar lembretes'));
    await fireEvent.press(screen.getByLabelText('Ativar lembretes'));
    expect(screen.getByLabelText('Ativar lembretes').props.accessibilityState.checked).toBe(false);
    await waitFor(async () => expect((await services.profile.getProfile())!.preferences.notifications.enabled).toBe(false));
    expect(resync).toHaveBeenCalled();
  });

  it('os botões de "Seus dados" deixam o texto quebrar linha em vez de cortar', async () => {
    const { services } = await createTestApp();
    await renderRouter(routes(services, { index: Settings }));
    for (const label of ['Exportar backup', 'Restaurar backup', 'Adicionar dados de exemplo', 'Apagar todos os dados']) {
      const text = await screen.findByText(label);
      const style = StyleSheet.flatten(text.props.style);
      expect(style.flexShrink).toBe(1);
      expect(text.props.numberOfLines).toBeUndefined();
    }
  });
});

describe('Botões', () => {
  it('rótulo flexível e centralizado, com largura limitada ao container', async () => {
    await render(<Button label="Um rótulo bem comprido para uma tela pequena" icon="add" onPress={() => undefined} />);
    const text = screen.getByText('Um rótulo bem comprido para uma tela pequena');
    expect(StyleSheet.flatten(text.props.style)).toMatchObject({ flexShrink: 1, textAlign: 'center' });
  });
});

describe('Aparência', () => {
  it('aplica a cor escolhida em todo o app, persiste e restaura a paleta original', async () => {
    const { services } = await createTestApp();
    await renderRouter(routes(services, { index: Appearance }));
    await fireEvent.press(await screen.findByLabelText(`Fundo principal: ${DEFAULT_THEME_COLORS.background}`));
    await fireEvent.press(screen.getByLabelText('Cor #EEF6FC'));
    expect(colors.background).toBe(DEFAULT_THEME_COLORS.background); // prévia ainda não aplicada
    await fireEvent.press(screen.getByLabelText('Aplicar cores'));
    await waitFor(() => expect(colors.background).toBe('#EEF6FC'));
    expect((await services.profile.getProfile())!.preferences.appearance.colors).toEqual({ background: '#EEF6FC' });

    jest.spyOn(Alert, 'alert').mockImplementation((_t, _m, buttons) => buttons?.[1]?.onPress?.());
    await fireEvent.press(await screen.findByLabelText('Restaurar paleta original'));
    await waitFor(() => expect(colors.background).toBe(DEFAULT_THEME_COLORS.background));
    expect((await services.profile.getProfile())!.preferences.appearance.colors).toEqual({});
  });

  it('bloqueia aplicar quando o contraste fica insuficiente', async () => {
    const { services } = await createTestApp();
    await renderRouter(routes(services, { index: Appearance }));
    await fireEvent.press(await screen.findByLabelText(`Texto principal: ${DEFAULT_THEME_COLORS.text}`));
    await fireEvent.press(screen.getByLabelText('Cor #F4EEF7'));
    expect(await screen.findByText('Ajuste para manter a leitura confortável')).toBeTruthy();
    expect(screen.getByLabelText('Aplicar cores').props.accessibilityState.disabled).toBe(true);
  });

  it('a paleta original passa em todas as verificações de contraste', () => {
    expect(checkThemeContrast(DEFAULT_THEME_COLORS)).toEqual([]);
  });
});
