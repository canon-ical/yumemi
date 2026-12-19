// yumemi yumemi/auth ── Lambda 用 IdP 殻(spec-02 / spec-03)。
// `target/lambda.mjs` の `lambda()` を再利用し、Function URL 到達時に
// `x-yumemi-origin-secret` の定時間検証と `x-forwarded-host` 復元を行う。
// メール送信は SES v2 (`createLambdaSesSender`) を既定配線する。

import { lambda } from '../server/target/lambda.mjs';
import { envOf } from '../server/target.mjs';
import { createLambdaSesSender } from '../server/aws/ses.mjs';
import { createRecordedMailer } from './mail.mjs';
import { nodePasswordHasher } from './password_node.mjs';
import { authHandlers } from './shell.mjs';
import { defaultAppClientFactory } from './app_client.mjs';

function defaultLambdaMailerFactory({ target, config }) {
  if (!config?.mail) return null;
  const rawEnv = target[envOf];
  return createRecordedMailer(createLambdaSesSender(rawEnv, target));
}

export function authLambdaApp(options = {}) {
  return authHandlers({
    passwordHasher: nodePasswordHasher,
    mailerFactory: defaultLambdaMailerFactory,
    appFactory: defaultAppClientFactory,
    ...options,
  });
}

export function authLambda(options, lambdaOptions = {}) {
  const app = authLambdaApp(options);
  return lambda(app, lambdaOptions);
}

export { lambda };
