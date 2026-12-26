import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { DeliveryResult } from '../queue/channel-job';

export interface PushPayload {
  title: string;
  body: string;
  data?: Record<string, string>;
}

const PUSH_APP = 'munaxa-school-push';

/** FCM error codes that mean a token is permanently invalid and should be pruned. */
const INVALID_TOKEN_CODES = new Set([
  'messaging/invalid-registration-token',
  'messaging/registration-token-not-registered',
  // Not 'messaging/invalid-argument': that is a bad message (too long, say), not a dead phone.
]);

/** The Google service account that sends School's pushes. */
interface PushCredential {
  projectId: string;
  clientEmail: string;
  privateKey: string;
}

/**
 * Firebase Cloud Messaging push. firebase-admin is imported lazily and only used when configured;
 * otherwise sends are logged (no-op) so the flow works without credentials. Reports invalid tokens
 * so the engine can prune them (token cleanup / rotation).
 *
 * The key comes either as one JSON value, FCM_SERVICE_ACCOUNT_JSON (the downloaded key file, as
 * Munaxa Work keeps it), or as FIREBASE_PROJECT_ID + FIREBASE_CLIENT_EMAIL + FIREBASE_PRIVATE_KEY.
 * It runs its own named Firebase app, so it never depends on (or clashes with) the sign-in one.
 */
@Injectable()
export class PushService {
  private readonly logger = new Logger(PushService.name);
  private readonly credential: PushCredential | null;
  private app: unknown;

  constructor(config: ConfigService) {
    this.credential = pushCredential(config);
  }

  get isConfigured(): boolean {
    return this.credential !== null;
  }

  async deliver(tokens: string[], payload: PushPayload): Promise<DeliveryResult> {
    if (tokens.length === 0) {
      return { ok: false, provider: 'fcm', response: { reason: 'no-tokens' } };
    }
    if (!this.credential) {
      this.logger.debug(`[push noop] ${tokens.length} token(s): ${payload.title}`);
      return { ok: true, provider: 'fcm', response: { noop: true, tokens: tokens.length } };
    }
    try {
      const admin = await import('firebase-admin');
      const credential = this.credential;
      this.app ??=
        admin.apps.find((a) => a?.name === PUSH_APP) ??
        admin.initializeApp({ credential: admin.credential.cert(credential) }, PUSH_APP);
      const messaging = admin.messaging(this.app as Parameters<typeof admin.messaging>[0]);
      const res = await messaging.sendEachForMulticast({
        tokens,
        notification: { title: payload.title, body: payload.body },
        data: payload.data,
        android: { priority: 'high' },
      });
      const invalidTokens: string[] = [];
      res.responses.forEach((r, i) => {
        const tok = tokens[i];
        if (tok && !r.success && r.error && INVALID_TOKEN_CODES.has(r.error.code)) {
          invalidTokens.push(tok);
        }
      });
      return {
        ok: res.successCount > 0,
        provider: 'fcm',
        response: { successCount: res.successCount, failureCount: res.failureCount },
        invalidTokens,
      };
    } catch (error) {
      this.logger.warn(`Push send failed: ${String(error)}`);
      return { ok: false, provider: 'fcm', response: { error: String(error) } };
    }
  }

  /** Backward-compatible best-effort fan-out (no result). */
  async sendToTokens(tokens: string[], payload: PushPayload): Promise<void> {
    await this.deliver(tokens, payload);
  }
}

/** The push key from the environment, or null when push is not set up. Never logs a value. */
export function pushCredential(config: ConfigService): PushCredential | null {
  const json = config.get<string>('FCM_SERVICE_ACCOUNT_JSON');
  if (json) {
    try {
      const key = JSON.parse(json) as {
        project_id?: unknown;
        client_email?: unknown;
        private_key?: unknown;
      };
      if (
        typeof key.project_id === 'string' &&
        typeof key.client_email === 'string' &&
        typeof key.private_key === 'string'
      ) {
        return {
          projectId: key.project_id,
          clientEmail: key.client_email,
          privateKey: key.private_key,
        };
      }
    } catch {
      // Not JSON: fall through to the three separate settings.
    }
  }
  const projectId = config.get<string>('FIREBASE_PROJECT_ID');
  const clientEmail = config.get<string>('FIREBASE_CLIENT_EMAIL');
  const privateKey = config.get<string>('FIREBASE_PRIVATE_KEY');
  if (projectId && clientEmail && privateKey) {
    return { projectId, clientEmail, privateKey: privateKey.replace(/\\n/g, '\n') };
  }
  return null;
}
