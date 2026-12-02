/**
 * Gera identificadores UUID v4. A implementação concreta é injetada:
 * expo-crypto no app, node:crypto nos testes.
 */
export type IdGenerator = () => string;
