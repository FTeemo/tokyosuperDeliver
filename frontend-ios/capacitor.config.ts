import { CapacitorConfig } from '@capacitor/cli';

const devUrl = process.env.CAP_SERVER_URL;

const config: CapacitorConfig = {
  appId: 'com.tokyosuper.deliverlocation',
  appName: 'DeliverLocation',
  webDir: 'dist',
  server: {
    cleartext: true,
    ...(devUrl ? { url: devUrl } : {})
  },
  plugins: {
    CapacitorUpdater: {
      autoUpdate: false
    }
  }
};

export default config;
