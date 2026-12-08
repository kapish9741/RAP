export const idempotencyHeader = () => ({ 'idempotency-key': crypto.randomUUID() });
