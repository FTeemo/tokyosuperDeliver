import { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.tokyosuper.deliverlocation',
  appName: 'DeliverLocation',
  webDir: 'dist',
  server: {
    cleartext: true
  }
};

export default config;