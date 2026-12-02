import { Stack } from 'expo-router';
import { render } from '@testing-library/react-native';
import { fireEvent, renderRouter, screen, waitFor } from 'expo-router/testing-library';
import { Alert } from 'react-native';

import Dashboard from '@/app/(tabs)/index';
import Metas from '@/app/(tabs)/metas';
import Onboarding from '@/app/onboarding';
import TaskEdit from '@/app/task/edit';
import type { Services } from '@/bootstrap/services';
import { ServicesProvider } from '@/presentation/AppProvider';
import { ErrorState } from '@/presentation/components/ui/states';

import { createTestApp } from '../support/fakes';

/**
 * Testes de interface com serviços REAIS sobre SQLite (node:sqlite): navegação,
 * formulários, estados vazios/erro e interações persistem de verdade no banco.
 */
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
});

describe('Início', () => {
  it('mostra saudação e estado vazio sem tarefas', async () => {
    const { services } = await createTestApp();
    await renderRouter(routes(services, { index: Dashboard }));
    expect(await screen.findByText(/Isabela/)).toBeTruthy();
    expect(await screen.findByText('Dia livre por aqui')).toBeTruthy();
  });

  it('concluir pela lista persiste no banco', async () => {
    const { services } = await createTestApp();
    const task = await services.tasks.create({ title: 'Regar as plantas', plannedDate: '2026-12-01' });
    await renderRouter(routes(services, { index: Dashboard }));
    await fireEvent.press(await screen.findByLabelText('Concluir Regar as plantas'));
    await waitFor(async () => expect((await services.tasks.get(task.id))?.status).toBe('completed'));
    expect(await screen.findByText('CONCLUÍDAS HOJE')).toBeTruthy();
  });
});

describe('Onboarding', () => {
  it('valida o nome antes de avançar', async () => {
    const { services } = await createTestApp({ onboard: false });
    await renderRouter(routes(services, { index: Onboarding }));
    await fireEvent.press(await screen.findByLabelText('Continuar'));
    // rótulo do campo + mensagem de validação
    expect(await screen.findAllByText('Como podemos te chamar?')).toHaveLength(2);
    await fireEvent.changeText(screen.getByLabelText('Como podemos te chamar?'), 'Isa');
    await fireEvent.press(screen.getByLabelText('Continuar'));
    expect(await screen.findByText('Como é o seu dia?')).toBeTruthy();
  });
});

describe('Formulário de tarefa', () => {
  it('exibe erro de validação do domínio e cria a tarefa quando válida', async () => {
    const { services } = await createTestApp();
    await renderRouter(routes(services, { index: () => null, 'task/edit': TaskEdit }), { initialUrl: '/task/edit' });
    await fireEvent.press(await screen.findByLabelText('Criar tarefa'));
    expect(await screen.findByText('Informe um título.')).toBeTruthy();

    await fireEvent.changeText(screen.getByLabelText('Título'), 'Estudar TypeScript');
    await fireEvent.press(screen.getByLabelText('Criar tarefa'));
    await waitFor(async () => expect((await services.tasks.listOpen()).map((t) => t.title)).toEqual(['Estudar TypeScript']));
  });
});

describe('Metas', () => {
  it('mostra estado vazio com ação', async () => {
    const { services } = await createTestApp();
    await renderRouter(routes(services, { index: Metas }));
    expect(await screen.findByText('Nenhum objetivo por aqui')).toBeTruthy();
    expect(screen.getByLabelText('Criar objetivo')).toBeTruthy();
  });

  it('lista objetivos com progresso real', async () => {
    const { services } = await createTestApp();
    const goal = await services.goals.create({ title: 'Ler 12 livros', steps: ['Escolher', 'Ler'] });
    const step = (await services.goals.get(goal.id)).steps[0]!;
    await services.goals.setStepCompleted(step.id, true);
    await renderRouter(routes(services, { index: Metas }));
    expect(await screen.findByText('Ler 12 livros')).toBeTruthy();
    expect(screen.getByText('50%')).toBeTruthy();
  });
});

describe('Estados de erro', () => {
  it('mostra mensagem amigável sem detalhes internos', async () => {
    const retry = jest.fn();
    await render(<ErrorState error={new Error('SQLITE_BUSY: database is locked')} onRetry={retry} />);
    expect(screen.queryByText(/SQLITE_BUSY/)).toBeNull();
    expect(screen.getByText(/Seus dados continuam salvos/)).toBeTruthy();
    await fireEvent.press(screen.getByLabelText('Tentar de novo'));
    expect(retry).toHaveBeenCalled();
  });
});
