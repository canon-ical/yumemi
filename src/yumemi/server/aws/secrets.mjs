// yumemi yumemi/server/aws -- Secrets Manager `GetSecretValue` (JSON protocol, `secretsmanager.GetSecretValue`).
import { call } from "./call.mjs";

/** Reads one secret. Returns the parsed JSON response (`SecretString`, `SecretBinary`, `VersionId`, `ARN`, `Name`). Throws `code: "ResourceNotFoundException"` if missing. */
export async function getSecretValue({ name }, creds) {
  return call(
    {
      method: "POST",
      url: `https://secretsmanager.${creds.region}.amazonaws.com/`,
      headers: { "content-type": "application/x-amz-json-1.1", "x-amz-target": "secretsmanager.GetSecretValue" },
      body: JSON.stringify({ SecretId: name }),
    },
    { creds, service: "secretsmanager", label: "secretsmanager GetSecretValue" },
  );
}
