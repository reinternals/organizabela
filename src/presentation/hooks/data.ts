import { useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Alert } from 'react-native';

import type { Services } from '@/bootstrap/services';
import { toUserMessage } from '@/core/errors';

import { useServices } from '../AppProvider';
import { useDataVersion } from '../state/dataVersion';

export interface QueryState<T> {
  data: T | undefined;
  error: unknown;
  loading: boolean;
  /** Recarrega manualmente (ex.: puxar para atualizar). */
  reload: () => Promise<void>;
}

/**
 * Lê dados dos serviços. Recarrega quando a tela ganha foco, quando os dados mudam (versão)
 * ou quando as dependências mudam. Telas nunca acessam SQLite diretamente.
 * `deps` deve conter apenas valores primitivos (ids, datas, filtros).
 */
export function useQuery<T>(fn: (services: Services) => Promise<T>, deps: (string | number | boolean | null | undefined)[] = []): QueryState<T> {
  const services = useServices();
  const version = useDataVersion((s) => s.version);
  const [data, setData] = useState<T | undefined>(undefined);
  const [error, setError] = useState<unknown>(null);
  const [loading, setLoading] = useState(true);
  const fnRef = useRef(fn);
  useLayoutEffect(() => {
    fnRef.current = fn;
  });
  const seq = useRef(0);
  const depsKey = deps.map((d) => String(d)).join('|');

  const reload = useCallback(async () => {
    const id = ++seq.current;
    try {
      const result = await fnRef.current(services);
      if (id === seq.current) {
        setData(result);
        setError(null);
      }
    } catch (e) {
      if (id === seq.current) setError(e);
    } finally {
      if (id === seq.current) setLoading(false);
    }
    // `version` e `depsKey` disparam o recarregamento; a função atual vem da ref.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [services, version, depsKey]);

  // Roda ao focar a tela e de novo sempre que `reload` muda (versão/dependências) enquanto focada.
  useFocusEffect(
    useCallback(() => {
      void reload();
    }, [reload]),
  );

  return { data, error, loading, reload };
}

export interface MutationState {
  running: boolean;
  error: string | null;
  /** Executa a escrita; devolve o resultado ou `undefined` em caso de erro (já exibido). */
  run: <R>(fn: (services: Services) => Promise<R>, opts?: { silent?: boolean }) => Promise<R | undefined>;
  clearError: () => void;
}

/** Executa escritas com tratamento de erro amigável e invalidação dos dados. */
export function useMutation(): MutationState {
  const services = useServices();
  const bump = useDataVersion((s) => s.bump);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const run = useCallback(
    async <R,>(fn: (s: Services) => Promise<R>, opts?: { silent?: boolean }) => {
      setRunning(true);
      setError(null);
      try {
        const result = await fn(services);
        bump();
        return result;
      } catch (e) {
        const message = toUserMessage(e);
        setError(message);
        if (!opts?.silent) Alert.alert('Ops', message);
        return undefined;
      } finally {
        setRunning(false);
      }
    },
    [services, bump],
  );

  return { running, error, run, clearError: () => setError(null) };
}

/**
 * Relógio de exibição: apenas atualiza a tela. A precisão do cronômetro vem dos
 * timestamps persistidos, nunca deste intervalo (spec §6.5).
 */
export function useNow(intervalMs = 1000, enabled = true): Date {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    if (!enabled) return;
    const id = setInterval(() => setNow(new Date()), intervalMs);
    return () => clearInterval(id);
  }, [intervalMs, enabled]);
  return now;
}

export function confirm(title: string, message: string, confirmLabel = 'Confirmar', destructive = false): Promise<boolean> {
  return new Promise((resolve) => {
    Alert.alert(title, message, [
      { text: 'Voltar', style: 'cancel', onPress: () => resolve(false) },
      { text: confirmLabel, style: destructive ? 'destructive' : 'default', onPress: () => resolve(true) },
    ]);
  });
}
