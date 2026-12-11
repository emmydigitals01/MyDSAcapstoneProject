export function getConfig(env = process.env) {
  const portText = env.PORT ?? "3000";
  const port = Number(portText);

  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error("PORT must be a whole number between 1 and 65535");
  }

  return { port };
}

export const config = getConfig();
export default config;
