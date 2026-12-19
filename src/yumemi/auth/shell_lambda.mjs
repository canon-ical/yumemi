// yumemi yumemi/auth ── Lambda 用 IdP 殻(spec-02)。
// `target/lambda.mjs` の `lambda()` を再利用し、Function URL 到達時に
// `x-yumemi-origin-secret` の定時間検証と `x-forwarded-host` 復元を行う。
// 不一致または `x-forwarded-host` 欠落時は IdP / AuthSystem を一切呼ばずに 403 空応答で遮断する。

import { lambda } from '../server/target/lambda.mjs';
import { authHandlers } from './shell.mjs';

export function authLambdaApp(options) {
  return authHandlers(options);
}

export function authLambda(options, lambdaOptions = {}) {
  const app = authLambdaApp(options);
  return lambda(app, lambdaOptions);
}

export { lambda };
