import { createHmac, randomBytes, createHash } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";

/**
 * Armazenamento de fotos (logos, banners, imagens de produto).
 * O banco guarda só a CHAVE; a URL pública é derivada pelo driver.
 *
 * Drivers (STORAGE_DRIVER):
 * - 'r2'    (padrão em produção): Cloudflare R2, S3-compatível.
 *           Vars: R2_ENDPOINT, R2_BUCKET, R2_ACCESS_KEY_ID,
 *           R2_SECRET_ACCESS_KEY, R2_PUBLIC_URL.
 * - 'local' (desenvolvimento): salva em ./uploads e serve em /uploads.
 */

export type UploadKind = "product" | "logo" | "banner";

const KIND_PREFIX: Record<UploadKind, string> = {
  product: "products",
  logo: "logos",
  banner: "banners",
};

export interface StorageDriver {
  /** Faz upload dos bytes e retorna a chave armazenada. */
  put(kind: UploadKind, storeId: number, ext: string, bytes: Buffer): Promise<string>;
  /** URL pública para uma chave (ou null quando não há chave). */
  getUrl(key: string | null | undefined): string | null;
  /** Nome do driver, para logs/health. */
  readonly name: string;
}

const ALLOWED_EXT = new Set(["jpg", "jpeg", "png", "webp", "gif", "avif"]);

export function normalizeExt(ext: string | undefined, fallback = "jpg"): string {
  const clean = (ext ?? "").toLowerCase().replace(/^\./, "").replace(/[^a-z0-9]/g, "");
  return ALLOWED_EXT.has(clean) ? clean : fallback;
}

export function makeKey(kind: UploadKind, storeId: number, ext: string): string {
  const stamp = Date.now();
  const rand = randomBytes(6).toString("hex");
  return `${KIND_PREFIX[kind]}/${storeId}/${stamp}-${rand}.${normalizeExt(ext)}`;
}

/** Decodifica base64 (aceita data URL `data:image/png;base64,...`). */
export function decodeBase64Image(imageBase64: string): Buffer {
  const m = imageBase64.match(/^data:[^;]+;base64,(.+)$/);
  return Buffer.from(m ? m[1] : imageBase64, "base64");
}

// ---------------------------------------------------------------- local ----
class LocalDriver implements StorageDriver {
  readonly name = "local";
  private dir = path.join(process.cwd(), "uploads");

  async put(kind: UploadKind, storeId: number, ext: string, bytes: Buffer): Promise<string> {
    const key = makeKey(kind, storeId, ext);
    const dest = path.join(this.dir, key);
    await mkdir(path.dirname(dest), { recursive: true });
    await writeFile(dest, bytes);
    return key;
  }

  getUrl(key: string | null | undefined): string | null {
    if (!key) return null;
    return `/uploads/${key}`;
  }
}

// ------------------------------------------------------------------- R2 ----
// Upload S3-compatível com assinatura SigV4 manual (sem SDK), via fetch.
// A leitura é pública: getUrl usa R2_PUBLIC_URL sem assinar nada.
function hmac(key: Buffer | string, data: string): Buffer {
  return createHmac("sha256", key).update(data).digest();
}
function sha256Hex(data: Buffer | string): string {
  return createHash("sha256").update(data).digest("hex");
}

class R2Driver implements StorageDriver {
  readonly name = "r2";
  private endpoint: string;
  private bucket: string;
  private accessKey: string;
  private secretKey: string;
  private publicUrl: string;

  constructor() {
    this.endpoint = (process.env.R2_ENDPOINT ?? "").replace(/\/$/, "");
    this.bucket = process.env.R2_BUCKET ?? "";
    this.accessKey = process.env.R2_ACCESS_KEY_ID ?? "";
    this.secretKey = process.env.R2_SECRET_ACCESS_KEY ?? "";
    this.publicUrl = (process.env.R2_PUBLIC_URL ?? "").replace(/\/$/, "");
    // A validação das credenciais acontece no put(): ler URLs públicas
    // (getUrl) não exige chaves e não pode quebrar as leituras.
  }

  private assertConfigured(): void {
    if (!this.endpoint || !this.bucket || !this.accessKey || !this.secretKey || !this.publicUrl) {
      throw new Error(
        "STORAGE_DRIVER=r2 exige R2_ENDPOINT, R2_BUCKET, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY e R2_PUBLIC_URL.",
      );
    }
  }

  async put(kind: UploadKind, storeId: number, ext: string, bytes: Buffer): Promise<string> {
    this.assertConfigured();
    const key = makeKey(kind, storeId, ext);
    const region = process.env.R2_REGION ?? "auto";
    const host = new URL(this.endpoint).host;
    const url = `${this.endpoint}/${this.bucket}/${key}`;
    const now = new Date();
    const amzDate = now.toISOString().replace(/[:-]/g, "").replace(/\.\d{3}/, "");
    const dateStamp = amzDate.slice(0, 8);
    const contentType = `image/${normalizeExt(ext) === "jpg" ? "jpeg" : normalizeExt(ext)}`;
    const payloadHash = sha256Hex(bytes);

    const canonicalHeaders =
      `content-type:${contentType}\nhost:${host}\nx-amz-content-sha256:${payloadHash}\nx-amz-date:${amzDate}\n`;
    const signedHeaders = "content-type;host;x-amz-content-sha256;x-amz-date";
    const canonicalRequest = [
      "PUT",
      `/${this.bucket}/${key}`,
      "",
      canonicalHeaders,
      signedHeaders,
      payloadHash,
    ].join("\n");
    const scope = `${dateStamp}/${region}/s3/aws4_request`;
    const stringToSign = ["AWS4-HMAC-SHA256", amzDate, scope, sha256Hex(canonicalRequest)].join("\n");
    const kDate = hmac(`AWS4${this.secretKey}`, dateStamp);
    const kRegion = hmac(kDate, region);
    const kService = hmac(kRegion, "s3");
    const kSigning = hmac(kService, "aws4_request");
    const signature = hmac(kSigning, stringToSign).toString("hex");
    const authorization =
      `AWS4-HMAC-SHA256 Credential=${this.accessKey}/${scope}, ` +
      `SignedHeaders=${signedHeaders}, Signature=${signature}`;

    const res = await fetch(url, {
      method: "PUT",
      headers: {
        "Content-Type": contentType,
        "x-amz-content-sha256": payloadHash,
        "x-amz-date": amzDate,
        Authorization: authorization,
      },
      body: bytes,
    });
    if (!res.ok) {
      throw new Error(`Falha no upload para o R2 (${res.status}): ${await res.text()}`);
    }
    return key;
  }

  getUrl(key: string | null | undefined): string | null {
    if (!key || !this.publicUrl) return null;
    return `${this.publicUrl}/${key}`;
  }
}

// -------------------------------------------------------------- factory ----
let driver: StorageDriver | null = null;

export function getStorage(): StorageDriver {
  if (driver) return driver;
  const which = (process.env.STORAGE_DRIVER ?? "r2").toLowerCase();
  driver = which === "local" ? new LocalDriver() : new R2Driver();
  return driver;
}

/** Para testes: permite trocar o driver em runtime. */
export function setStorageForTest(d: StorageDriver): void {
  driver = d;
}
