/** Fonte de tempo injetável. Regras de negócio usam Clock, nunca `new Date()` diretamente. */
export interface Clock {
  now(): Date;
}

export const systemClock: Clock = {
  now: () => new Date(),
};

/** Relógio controlável para testes e simulações. */
export class ManualClock implements Clock {
  private current: number;

  constructor(initial: Date | string) {
    this.current = new Date(initial).getTime();
  }

  now(): Date {
    return new Date(this.current);
  }

  set(date: Date | string): void {
    this.current = new Date(date).getTime();
  }

  advanceSeconds(seconds: number): void {
    this.current += seconds * 1000;
  }

  advanceMinutes(minutes: number): void {
    this.advanceSeconds(minutes * 60);
  }
}
