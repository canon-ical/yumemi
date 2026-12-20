// test/yumemi_auth_f5_check.mjs
// F5 検証: 仕様整合性 / Critical 検出性 / 機能充足性
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = process.cwd();
let modsPromise = null;
function loadMods() {
  if (!modsPromise) {
    modsPromise = Promise.all([
      import(pathToFileURL(path.join(root, 'src/yumemi/auth/crypto.mjs')).href),
      import(pathToFileURL(path.join(root, 'src/yumemi/auth/password_shared.mjs')).href),
      import(pathToFileURL(path.join(root, 'src/yumemi/auth/password_node.mjs')).href),
      import(pathToFileURL(path.join(root, 'src/yumemi/auth/password_workers.mjs')).href),
      import(pathToFileURL(path.join(root, 'build/dev/javascript/yumemi/yumemi/gen_ffi.mjs')).href),
    ]).then(([cryptoMod, sharedMod, nodeMod, workersMod, genFfiMod]) => ({
      ...cryptoMod,
      ...sharedMod,
      nodeHashPassword: nodeMod.hashPassword,
      nodeVerifyPassword: nodeMod.verifyPassword,
      createWorkersPasswordHasher: workersMod.createWorkersPasswordHasher,
      emit_auth_wasm: genFfiMod.emit_auth_wasm,
    }));
  }
  return modsPromise;
}

const DEFAULT_POLICY = {
  memoryKib: 19456,
  iterations: 2,
  parallelism: 1,
  minLength: 6,
  maxLength: 256,
  requireLetterAndDigit: true,
};

function makeTarget(secrets) {
  return {
    async secret(name) {
      if (!(name in secrets)) throw new Error(`missing secret: ${name}`);
      return secrets[name];
    },
  };
}

const VALID_SECRETS = {
  PEPPER: 'test-pepper-secret-0123456789abcdef',
  EMAIL_HMAC: 'test-email-hmac-secret-0123456789ab',
  PHONE_HMAC: 'test-phone-hmac-secret-0123456789ab',
  PROOF_HMAC: 'test-proof-hmac-secret-0123456789ab',
  KEK_IDP: Buffer.alloc(32, 0x42).toString('base64'),
  SHORT_KEK: Buffer.alloc(32, 0x24).toString('base64url'),
};

// VALID_SECRETS.PEPPER・'CorrectHorse1'・salt [0..15] の MuseArch 式の PHC(check_spec_consistency の注)
const MUSEARCH_GOLDEN_PHC =
  '$argon2id$v=19$m=19456,t=2,p=1$AAECAwQFBgcICQoLDA0ODw$Xq7oJUr0eKvIUpaVU/cFKy4Kq7udFyMGsOuyyaW33XU';

const SAME_SECRET_VALUE = 'same-hmac-secret-for-domain-sep-0123';
const SAME_KEY_SECRETS = {
  PEPPER: SAME_SECRET_VALUE,
  EMAIL_HMAC: SAME_SECRET_VALUE,
  PHONE_HMAC: SAME_SECRET_VALUE,
  PROOF_HMAC: SAME_SECRET_VALUE,
  KEK_IDP: VALID_SECRETS.KEK_IDP,
};

// Local devDependency の hash-wasm パッケージが存在するディレクトリを探す
function findHashWasmAppDir() {
  const candidates = [
    path.resolve(process.cwd(), 'node_modules/hash-wasm'),
  ];
  const hit = candidates.find((p) => fs.existsSync(path.join(p, 'package.json')));
  return hit ? path.resolve(hit, '../..') : null;
}

// 抽出済み argon2_wasm.mjs を、事前コンパイル済み WebAssembly.Module のみで読み込む(動的 compile 禁止)
async function loadStaticWorkersHasher(destDir, createWorkersPasswordHasher) {
  const argon2Bytes = fs.readFileSync(path.join(destDir, 'argon2.wasm'));
  const blake2bBytes = fs.readFileSync(path.join(destDir, 'blake2b.wasm'));
  assert.equal(WebAssembly.validate(argon2Bytes), true, 'argon2.wasm must be valid Wasm');
  assert.equal(WebAssembly.validate(blake2bBytes), true, 'blake2b.wasm must be valid Wasm');

  const argon2Module = await WebAssembly.compile(argon2Bytes);
  const blake2bModule = await WebAssembly.compile(blake2bBytes);

  const gluePath = path.join(destDir, 'argon2_wasm.mjs');
  const glue = fs.readFileSync(gluePath, 'utf8');
  assert.equal(
    glue.includes('WebAssembly.compile('),
    false,
    'generated argon2_wasm.mjs must not contain dynamic WebAssembly.compile(',
  );
  assert.match(glue, /import argon2Module from "\.\/argon2\.wasm";/);
  assert.match(glue, /import blake2bModule from "\.\/blake2b\.wasm";/);

  // 動的 Wasm import だけ差し替えて一時 mjs として評価する
  const patched = glue
    .replace(
      'import argon2Module from "./argon2.wasm";',
      'const argon2Module = globalThis.__yumemiTestArgon2Module;',
    )
    .replace(
      'import blake2bModule from "./blake2b.wasm";',
      'const blake2bModule = globalThis.__yumemiTestBlake2bModule;',
    );
  const testGluePath = path.join(destDir, 'argon2_wasm_node_test.mjs');
  fs.writeFileSync(testGluePath, patched);

  const origCompile = WebAssembly.compile;
  globalThis.__yumemiTestArgon2Module = argon2Module;
  globalThis.__yumemiTestBlake2bModule = blake2bModule;
  WebAssembly.compile = () => {
    throw new Error('dynamic WebAssembly.compile is forbidden on Workers');
  };
  try {
    const mod = await import(`${pathToFileURL(testGluePath).href}?t=${Date.now()}`);
    const hasher = createWorkersPasswordHasher({
      argon2id: mod.argon2id,
      argon2Verify: mod.argon2Verify,
    });
    return { hasher, mod };
  } finally {
    WebAssembly.compile = origCompile;
    delete globalThis.__yumemiTestArgon2Module;
    delete globalThis.__yumemiTestBlake2bModule;
  }
}

async function runCase(fn) {
  try {
    await fn();
    return '';
  } catch (err) {
    return err instanceof Error ? err.stack || err.message : String(err);
  }
}

// ── 1. 仕様整合性 ───────────────────────────────────────────────────────────

export function check_spec_consistency() {
  return runCase(async () => {
    const {
      base64NoPad,
      pepperHmacBytes,
      timingSafeEqualBytes,
      encodeArgon2idPhc,
      hex,
      nodeHashPassword,
      nodeVerifyPassword,
      emit_auth_wasm,
      createWorkersPasswordHasher,
      currentScheme,
      verifyLegacyPbkdf2,
      needsRehash,
    } = await loadMods();
    const target = makeTarget(VALID_SECRETS);
    const password = 'CorrectHorse1';
    const salt = Uint8Array.from({ length: 16 }, (_, i) => i);
    assert.equal(base64NoPad(salt), 'AAECAwQFBgcICQoLDA0ODw');

    // pepperHmacBytes は生 32 byte Uint8Array であり hex 文字列化しない
    const peppered = await pepperHmacBytes(target, password);
    assert.ok(peppered instanceof Uint8Array);
    assert.equal(peppered.byteLength, 32);
    const expectedHmac = new Uint8Array(
      crypto.createHmac('sha256', VALID_SECRETS.PEPPER).update(password, 'utf8').digest(),
    );
    assert.equal(timingSafeEqualBytes(peppered, expectedHmac), true);

    // node:crypto.argon2 直接実行結果と encodeArgon2idPhc の整合
    const rawDerived = await new Promise((resolve, reject) => {
      crypto.argon2(
        'argon2id',
        {
          message: peppered,
          nonce: salt,
          parallelism: 1,
          tagLength: 32,
          memory: 19456,
          passes: 2,
        },
        (err, buf) => (err ? reject(err) : resolve(new Uint8Array(buf))),
      );
    });
    const nodePhc = encodeArgon2idPhc({
      memoryKib: 19456,
      iterations: 2,
      parallelism: 1,
      salt,
      hash: rawDerived,
    });
    assert.match(
      nodePhc,
      /^\$argon2id\$v=19\$m=19456,t=2,p=1\$AAECAwQFBgcICQoLDA0ODw\$[A-Za-z0-9+/]+$/,
    );
    // 固定ベクタ: 上の PEPPER・password・salt [0..15] を MuseArch の式(musearch/auth/src/gen/password.mjs の hmac
    // = HMAC-SHA256(UTF8(PEPPER), UTF8(password)) の生 32 byte)のまま hash-wasm 4.12.0 の argon2id へ通した PHC。
    // A0-1 の `T0rH+…` は PEPPER・password が正典に残っていないため再現できず、同じ式で入力を固定した値で 1 バイトを縛る
    assert.equal(nodePhc, MUSEARCH_GOLDEN_PHC, 'node argon2 must match the MuseArch-formula golden PHC byte for byte');
    const goldenRow = { password_hash: MUSEARCH_GOLDEN_PHC, password_scheme: 'argon2id$v=19$m=19456,t=2,p=1' };
    assert.equal(await nodeVerifyPassword(password, goldenRow, target), true);
    assert.equal(await nodeVerifyPassword('CorrectHorse2', goldenRow, target), false);

    // hex 化した pepper では検証が通らないこと(生 32 byte 必須)
    const hexPepperedDerived = await new Promise((resolve, reject) => {
      crypto.argon2(
        'argon2id',
        {
          message: Buffer.from(hex(peppered), 'utf8'),
          nonce: salt,
          parallelism: 1,
          tagLength: 32,
          memory: 19456,
          passes: 2,
        },
        (err, buf) => (err ? reject(err) : resolve(new Uint8Array(buf))),
      );
    });
    assert.equal(timingSafeEqualBytes(rawDerived, hexPepperedDerived), false);

    // password_node.mjs が生成したハッシュの検証
    const nodeCreated = await nodeHashPassword(password, target, DEFAULT_POLICY);
    assert.equal(nodeCreated.passwordScheme, 'argon2id$v=19$m=19456,t=2,p=1');
    assert.equal(
      await nodeVerifyPassword(
        password,
        { password_hash: nodeCreated.passwordHash, password_scheme: nodeCreated.passwordScheme },
        target,
      ),
      true,
    );
    assert.equal(
      await nodeVerifyPassword(
        'WrongPass1',
        { password_hash: nodeCreated.passwordHash, password_scheme: nodeCreated.passwordScheme },
        target,
      ),
      false,
    );

    // Workers 静的 Wasm 抽出 & バイト完全一致 & 相互検証
    const appDir = findHashWasmAppDir();
    assert.ok(appDir, 'hash-wasm package must be available for static Wasm test');
    const tmpOut = fs.mkdtempSync(path.join(os.tmpdir(), 'yumemi-f5-wasm-'));
    try {
      const err = emit_auth_wasm(tmpOut, appDir);
      assert.equal(err, '');
      const destDir = path.join(tmpOut, 'src/gen/auth');
      const { hasher: workersHasher, mod: wasmMod } = await loadStaticWorkersHasher(destDir, createWorkersPasswordHasher);

      // 動的 WebAssembly.compile を禁止した状態で Workers が同一 salt から同一 PHC を生成すること
      const origCompile = WebAssembly.compile;
      WebAssembly.compile = () => {
        throw new Error('dynamic WebAssembly.compile is forbidden on Workers');
      };
      try {
        const wasmPhc = await wasmMod.argon2id({
          password: peppered,
          salt,
          parallelism: 1,
          iterations: 2,
          memorySize: 19456,
          hashLength: 32,
          outputType: 'encoded',
        });
        assert.equal(wasmPhc, nodePhc, 'Workers static Wasm and Node argon2 must produce identical PHC');
        assert.equal(
          await workersHasher.verifyPassword(
            password,
            { password_hash: MUSEARCH_GOLDEN_PHC, password_scheme: 'argon2id$v=19$m=19456,t=2,p=1' },
            target,
          ),
          true,
        );

        // 相互検証: Node 生成 -> Workers 検証 / Workers 生成 -> Node 検証
        assert.equal(
          await workersHasher.verifyPassword(
            password,
            { password_hash: nodeCreated.passwordHash, password_scheme: nodeCreated.passwordScheme },
            target,
          ),
          true,
        );
        const workersCreated = await workersHasher.hashPassword(password, target, DEFAULT_POLICY);
        assert.equal(workersCreated.passwordScheme, currentScheme(DEFAULT_POLICY));
        assert.equal(
          await nodeVerifyPassword(
            password,
            {
              password_hash: workersCreated.passwordHash,
              password_scheme: workersCreated.passwordScheme,
            },
            target,
          ),
          true,
        );
      } finally {
        WebAssembly.compile = origCompile;
      }
    } finally {
      fs.rmSync(tmpOut, { recursive: true, force: true });
    }

    // レガシー PBKDF2 互換(pepper 無し) + needsRehash(null) === true
    const legacySalt = Uint8Array.from([1, 2, 3, 4, 5, 6, 7, 8]);
    const legacyIter = 1000;
    const legacyDerived = crypto.pbkdf2Sync(password, legacySalt, legacyIter, 32, 'sha256');
    const legacyStored = `pbkdf2-sha256$${legacyIter}$${hex(legacySalt)}$${hex(legacyDerived)}`;
    assert.equal(await verifyLegacyPbkdf2(password, legacyStored), true);
    assert.equal(await verifyLegacyPbkdf2('WrongPass1', legacyStored), false);
    assert.equal(
      await nodeVerifyPassword(
        password,
        { password_hash: legacyStored, password_scheme: null },
        target,
      ),
      true,
    );
    assert.equal(needsRehash(null, DEFAULT_POLICY), true);
    assert.equal(needsRehash(null, currentScheme(DEFAULT_POLICY)), true);
  });
}

// ── 2. Critical 検出性 ──────────────────────────────────────────────────────

export function check_critical_detection() {
  return runCase(async () => {
    const {
      HARD_MAX_PASSWORD_LENGTH,
      validatePasswordInput,
      validateNewPassword,
      nodeHashPassword,
      nodeVerifyPassword,
      hex,
      unhex,
      base64url,
      decodeBase64Any,
      pepperHmacBytes,
      ticketCodeHmac,
      checkCodeHmac,
      emailHmac,
      mailStopMac,
      emailHitHmac,
      phoneHmac,
      phoneHitHmac,
      browserHmac,
      appSessionHmac,
      proofHash,
      proofHmac,
      staticSecretHmac,
      readSecretMin32,
      encryptEmail,
      decryptEmail,
      sealReplayHex,
      openReplayHex,
      sealText,
      openText,
      verifyLegacyPbkdf2,
      parseArgon2idPhc,
    } = await loadMods();
    const target = makeTarget(VALID_SECRETS);
    const sameKeyTarget = makeTarget(SAME_KEY_SECRETS);

    // ① 257 文字パスワードが計算前に即拒否されること
    const tooLong = 'a'.repeat(HARD_MAX_PASSWORD_LENGTH) + '1';
    let secretCalled = false;
    const spyTarget = {
      async secret() {
        secretCalled = true;
        return VALID_SECRETS.PEPPER;
      },
    };
    assert.throws(() => validatePasswordInput(tooLong, DEFAULT_POLICY), (err) => err.status === 400 && err.code === 'invalid_argument');
    assert.throws(() => validateNewPassword(tooLong, DEFAULT_POLICY), (err) => err.status === 400 && err.code === 'invalid_argument');
    await assert.rejects(() => nodeHashPassword(tooLong, spyTarget, DEFAULT_POLICY), (err) => err.status === 400 && err.code === 'invalid_argument');
    assert.equal(await nodeVerifyPassword(tooLong, { password_hash: 'x', password_scheme: 'argon2id$v=19$m=19456,t=2,p=1' }, spyTarget), false);
    assert.equal(secretCalled, false, 'pepper secret must not be read for >256 password');

    // ② 同一入力・同一秘密鍵でも 12 ドメイン分離 HMAC の出力がすべて互いに異なること
    // 仕様の単射根拠に従った実入力形を各用途へ渡したときと、同一生文字列を渡したときの両方を確認
    const ticketHash = 'a'.repeat(64);
    const values = {
      pepper: hex(await pepperHmacBytes(sameKeyTarget, 'same-input')),
      ticketCode: await ticketCodeHmac(sameKeyTarget, ticketHash, '123456'),
      checkCode: await checkCodeHmac(sameKeyTarget, ticketHash, 'ctx', 'sess'),
      email: await emailHmac(sameKeyTarget, 'user@example.test'),
      mailStop: await mailStopMac(sameKeyTarget, 'party-123'),
      emailHit: await emailHitHmac(sameKeyTarget, 'user@example.test'),
      phone: await phoneHmac(sameKeyTarget, '+819012345678'),
      phoneHit: await phoneHitHmac(sameKeyTarget, '+819012345678'),
      browser: await browserHmac(sameKeyTarget, 'A'.repeat(43)),
      appSession: await appSessionHmac(sameKeyTarget, 'b'.repeat(32)),
      proof: await proofHmac(sameKeyTarget, `yma_${'C'.repeat(43)}`),
      staticSecret: await staticSecretHmac(sameKeyTarget, 'secret-val'),
    };
    const entries = Object.entries(values);
    assert.equal(entries.length, 12);
    assert.equal(
      new Set(entries.map(([, v]) => v)).size,
      12,
      'all 12 domain-separated HMAC outputs must be pairwise distinct',
    );
    // 同一の raw value でも接頭辞付きドメイン分離が働くこと
    const sameRaw = 'user@example.test';
    const rawEmails = [
      await emailHmac(sameKeyTarget, sameRaw),
      await mailStopMac(sameKeyTarget, sameRaw),
      await emailHitHmac(sameKeyTarget, sameRaw),
    ];
    assert.equal(new Set(rawEmails).size, 3);
    const rawPhones = [
      await phoneHmac(sameKeyTarget, '+819000000000'),
      await phoneHitHmac(sameKeyTarget, '+819000000000'),
    ];
    assert.equal(new Set(rawPhones).size, 2);
    const rawProofs = [
      await browserHmac(sameKeyTarget, 'tok'),
      await appSessionHmac(sameKeyTarget, 'tok'),
      await staticSecretHmac(sameKeyTarget, 'tok'),
    ];
    assert.equal(new Set(rawProofs).size, 3);
    assert.equal(await proofHash(sameKeyTarget, 'tok'), await browserHmac(sameKeyTarget, 'tok'));
    assert.equal(await proofHash(sameKeyTarget, 'tok'), await proofHmac(sameKeyTarget, 'tok'));

    // ticketCode と checkCode が同一プレフィックスでも第 3 区間 "check:" で分離されること
    assert.notEqual(
      await ticketCodeHmac(sameKeyTarget, ticketHash, 'ctx:sess'),
      await checkCodeHmac(sameKeyTarget, ticketHash, 'ctx', 'sess'),
    );

    // 秘密鍵 32 文字未満 / KEK 32 byte 以外は 503 unavailable
    const shortSecretTarget = makeTarget({ PEPPER: 'too-short' });
    await assert.rejects(() => readSecretMin32(shortSecretTarget, 'PEPPER'), (err) => err.status === 503 && err.code === 'unavailable');
    const shortKekTarget = makeTarget({ KEK_IDP: Buffer.alloc(16, 1).toString('base64') });
    await assert.rejects(() => encryptEmail('a@b.test', shortKekTarget), (err) => err.status === 503 && err.code === 'unavailable');
    const badKekTarget = makeTarget({ KEK_IDP: '!!!not-base64!!!' });
    await assert.rejects(() => encryptEmail('a@b.test', badKekTarget), (err) => err.status === 503 && err.code === 'unavailable');

    // ③ AES-GCM で AAD 違い・改ざん 1 bit で復号が確実に失敗すること
    const enc = await encryptEmail('alice@example.test', target);
    const ctBytes = unhex(enc.ciphertextHex);
    ctBytes[0] ^= 0x01;
    await assert.rejects(() => decryptEmail(hex(ctBytes), enc.nonceHex, target));
    const nonceBytes = unhex(enc.nonceHex);
    nonceBytes[0] ^= 0x01;
    await assert.rejects(() => decryptEmail(enc.ciphertextHex, hex(nonceBytes), target));

    // email 暗号文を別 AAD (sealText/openText) として開けないこと
    const crossSealed = `${base64url(unhex(enc.nonceHex))}.${base64url(unhex(enc.ciphertextHex))}`;
    await assert.rejects(() => openText(target, 'KEK_IDP', 'phone-replay:x', crossSealed));
    assert.equal(await openText(target, 'KEK_IDP', 'email', crossSealed), 'alice@example.test');

    // SMS replay: 別 ticketHash・1 bit 改ざんは null
    const replaySealed = await sealReplayHex(target, ticketHash, { sessionInfo: 's1' });
    assert.equal(await openReplayHex(target, 'b'.repeat(64), replaySealed), null);
    const replayBytes = unhex(replaySealed);
    replayBytes[replayBytes.length - 1] ^= 0x01;
    assert.equal(await openReplayHex(target, ticketHash, hex(replayBytes)), null);

    // 署名鍵封印: 別 kid・1 bit 改ざんは reject
    const keySealed = await sealText(target, 'SHORT_KEK', 'kid-1', '{"kty":"EC"}');
    await assert.rejects(() => openText(target, 'SHORT_KEK', 'kid-2', keySealed));
    const [nPart, bPart] = keySealed.split('.');
    const bodyBytes = decodeBase64Any(bPart);
    bodyBytes[0] ^= 0x01;
    await assert.rejects(() => openText(target, 'SHORT_KEK', 'kid-1', `${nPart}.${base64url(bodyBytes)}`));

    // ④ password_workers.mjs のソースに動的 Wasm コンパイルが含まれないこと
    const workersSource = fs.readFileSync(
      path.resolve(process.cwd(), 'src/yumemi/auth/password_workers.mjs'),
      'utf8',
    );
    assert.equal(
      workersSource.includes('WebAssembly.compile'),
      false,
      'password_workers.mjs must not contain WebAssembly.compile',
    );

    // レガシー PBKDF2 の iterations 上限超過・scheme 不一致は拒否
    assert.equal(await verifyLegacyPbkdf2('Pass123', `pbkdf2-sha256$100001$0102$${'0'.repeat(64)}`), false);
    assert.equal(await verifyLegacyPbkdf2('Pass123', `pbkdf2-sha256$0$0102$${'0'.repeat(64)}`), false);
    assert.equal(parseArgon2idPhc('$argon2id$v=19$m=100,t=2,p=1$AAECAwQFBgcICQoLDA0ODw$AAECAwQFBgcICQoLDA0ODw'), null);
    assert.equal(parseArgon2idPhc('$argon2i$v=19$m=19456,t=2,p=1$AAECAwQFBgcICQoLDA0ODw$AAECAwQFBgcICQoLDA0ODw'), null);
  });
}

// ── 3. 機能充足性 ───────────────────────────────────────────────────────────

export function check_functional_completeness() {
  return runCase(async () => {
    const {
      randomBytes,
      randomHex,
      randomBase64url,
      randomToken,
      sha256Hex,
      timingSafeEqualHex,
      timingSafeEqualString,
      validateNewPassword,
      currentScheme,
      needsRehash,
      encryptEmail,
      decryptEmail,
      sealReplayHex,
      openReplayHex,
      sealText,
      openText,
      emit_auth_wasm,
    } = await loadMods();
    const target = makeTarget(VALID_SECRETS);

    // 乱数・hex・base64・SHA-256・定時間比較
    assert.equal(randomBytes(32).byteLength, 32);
    assert.match(randomHex(16), /^[0-9a-f]{32}$/);
    assert.match(randomBase64url(32), /^[A-Za-z0-9_-]{43}$/);
    assert.match(randomToken(), /^[A-Za-z0-9_-]{43}$/);
    assert.equal(
      await sha256Hex('abc'),
      'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
    );
    assert.equal(timingSafeEqualHex('abcd', 'ABCD'), true);
    assert.equal(timingSafeEqualHex('abcd', 'abce'), false);
    assert.equal(timingSafeEqualHex('abc', 'abc'), false);
    assert.equal(timingSafeEqualHex('zz', 'zz'), false);
    assert.equal(timingSafeEqualString('alpha', 'alpha'), true);
    assert.equal(timingSafeEqualString('alpha', 'alphb'), false);

    // パスワード強度検査境界(最小長・英字+数字・制御文字・空白のみ・NFKC 禁止)
    validateNewPassword('abc123', DEFAULT_POLICY);
    validateNewPassword('a'.repeat(255) + '1', DEFAULT_POLICY);
    assert.throws(() => validateNewPassword('ab123', DEFAULT_POLICY), (e) => e.reason === 'weak');
    assert.throws(() => validateNewPassword('abcdef', DEFAULT_POLICY), (e) => e.reason === 'weak');
    assert.throws(() => validateNewPassword('123456', DEFAULT_POLICY), (e) => e.reason === 'weak');
    assert.throws(() => validateNewPassword('      ', DEFAULT_POLICY), (e) => e.reason === 'invalid');
    assert.throws(() => validateNewPassword('abc\n123', DEFAULT_POLICY), (e) => e.reason === 'invalid');
    assert.throws(() => validateNewPassword('abc\u0000123', DEFAULT_POLICY), (e) => e.reason === 'invalid');
    // 全角英数字を NFKC 正規化しないので英字+数字必須を満たさず拒否
    assert.throws(() => validateNewPassword('ａｂｃ１２３', DEFAULT_POLICY), (e) => e.reason === 'weak');

    // needsRehash(文字列完全一致、大小比較しない)
    const cur = currentScheme(DEFAULT_POLICY);
    assert.equal(cur, 'argon2id$v=19$m=19456,t=2,p=1');
    assert.equal(needsRehash(cur, DEFAULT_POLICY), false);
    assert.equal(needsRehash(cur, cur), false);
    assert.equal(needsRehash('argon2id$v=19$m=32768,t=2,p=1', DEFAULT_POLICY), true);
    assert.equal(needsRehash('argon2id$v=19$m=19456,t=3,p=1', cur), true);

    // メール・replay・署名鍵の封印/復号ラウンドトリップ
    const mail = await encryptEmail('bob@example.test', target);
    assert.match(mail.nonceHex, /^[0-9a-f]{24}$/);
    assert.equal(await decryptEmail(mail.ciphertextHex, mail.nonceHex, target), 'bob@example.test');

    const th = 'f'.repeat(64);
    const replayPayload = { ok: true, sessionInfo: 'fb-session-123' };
    const replayHex = await sealReplayHex(target, th, replayPayload);
    assert.deepEqual(await openReplayHex(target, th, replayHex), replayPayload);

    const jwk = '{"kty":"EC","crv":"P-256","x":"1","y":"2","d":"3"}';
    const sealedJwk = await sealText(target, 'SHORT_KEK', 'kid-2026-12', jwk);
    assert.equal(sealedJwk.split('.').length, 2);
    assert.equal(await openText(target, 'SHORT_KEK', 'kid-2026-12', sealedJwk), jwk);

    // emit_auth_wasm: hash-wasm が無い appDir では英語エラー文字列を返す(cwd フォールバックも空にする)
    const emptyDir = fs.mkdtempSync(path.join(os.tmpdir(), 'yumemi-f5-empty-'));
    const prevCwd = process.cwd();
    try {
      process.chdir(emptyDir);
      const missingErr = emit_auth_wasm(emptyDir, emptyDir);
      assert.match(missingErr, /hash-wasm/);
    } finally {
      process.chdir(prevCwd);
      fs.rmSync(emptyDir, { recursive: true, force: true });
    }
  });
}

// 同期 FFI ラッパー(gleeunit は gleam_javascript 非依存のため子 node で非同期検証を実行)
export function run_section(section) {
  const result = spawnSync(
    process.execPath,
    [path.resolve('test/yumemi_auth_f5_check.mjs'), section],
    { encoding: 'utf8', maxBuffer: 16 * 1024 * 1024, timeout: 120000 },
  );
  if (result.error) return result.error.message;
  if (result.status !== 0) {
    return `${result.stdout}${result.stderr}`.trim() || `exit ${result.status}`;
  }
  return (result.stdout || '').trim();
}

const SECTIONS = {
  spec_consistency: check_spec_consistency,
  critical_detection: check_critical_detection,
  functional_completeness: check_functional_completeness,
};

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const section = process.argv[2];
  if (section) {
    const fn = SECTIONS[section];
    if (!fn) {
      console.error(`unknown section: ${section}`);
      process.exit(2);
    }
    const err = await fn();
    if (err) {
      console.error(err);
      process.exit(1);
    }
  } else {
    let failed = 0;
    for (const [name, fn] of Object.entries(SECTIONS)) {
      const err = await fn();
      if (err) {
        console.log(`NG ${name}: ${err}`);
        failed += 1;
      } else {
        console.log(`ok ${name}`);
      }
    }
    if (failed > 0) process.exit(1);
  }
}
