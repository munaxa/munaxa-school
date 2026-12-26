import { ConfigService } from '@nestjs/config';
import { pushCredential } from './push.service';

describe('pushCredential — where the push key comes from', () => {
  it('reads the downloaded key file kept as one value (as Munaxa Work does)', () => {
    const config = new ConfigService({
      FCM_SERVICE_ACCOUNT_JSON: JSON.stringify({
        project_id: 'munaxa-school',
        client_email: 'push@munaxa-school.iam.gserviceaccount.com',
        private_key: 'fake-key-line-1\nfake-key-line-2\n',
      }),
    });
    expect(pushCredential(config)).toEqual({
      projectId: 'munaxa-school',
      clientEmail: 'push@munaxa-school.iam.gserviceaccount.com',
      privateKey: 'fake-key-line-1\nfake-key-line-2\n',
    });
  });

  it('reads the three separate settings, turning \\n back into new lines', () => {
    const config = new ConfigService({
      FIREBASE_PROJECT_ID: 'p',
      FIREBASE_CLIENT_EMAIL: 'e@p.iam.gserviceaccount.com',
      FIREBASE_PRIVATE_KEY: 'line1\\nline2',
    });
    expect(pushCredential(config)?.privateKey).toBe('line1\nline2');
  });

  it('is off when nothing (or a broken value) is set', () => {
    expect(pushCredential(new ConfigService({}))).toBeNull();
    expect(pushCredential(new ConfigService({ FCM_SERVICE_ACCOUNT_JSON: 'not json' }))).toBeNull();
  });
});
