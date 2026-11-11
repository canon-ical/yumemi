// yumemi yumemi/server/aws ── Secrets Manager の `GetSecretValue`(JSON の protocol、`secretsmanager.GetSecretValue`、0.16)。
import { call } from "./call.mjs";

/** 秘密を 1 つ読む。返りは JSON を読んだ値(`SecretString`・`SecretBinary`・`VersionId`・`ARN`・`Name`)。無ければ `code: "ResourceNotFoundException"`。 */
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
