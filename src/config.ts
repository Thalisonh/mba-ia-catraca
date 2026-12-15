export interface Config {
  port: number;
  databaseUrl: string;
  sessionSecret: string;
  partnerApiKey: string;
  /** Multiplica os atrasos do gateway simulado. 1 = modo padrão do brief. */
  gatewayDelayScale: number;
  /** Intervalo, em ms, com que o worker do gateway processa respostas vencidas. */
  gatewayTickMs: number;
}

function num(value: string | undefined, fallback: number): number {
  if (value === undefined || value === '') return fallback;
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) throw new Error(`valor numérico inválido: ${value}`);
  return parsed;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  return {
    port: num(env.PORT, 3000),
    databaseUrl: env.DATABASE_URL ?? 'postgres://catraca:catraca@localhost:5432/catraca',
    sessionSecret: env.SESSION_SECRET ?? 'dev-session-secret-change-me',
    partnerApiKey: env.PARTNER_API_KEY ?? 'catraca-parceiro-demo-key',
    gatewayDelayScale: num(env.GATEWAY_DELAY_SCALE, 1),
    gatewayTickMs: num(env.GATEWAY_TICK_MS, 250),
  };
}
