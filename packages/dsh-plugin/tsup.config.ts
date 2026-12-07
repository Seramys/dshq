import { defineConfig } from 'tsup'

export default defineConfig([
  {
    entry: { index: 'src/index.ts' },
    format: ['esm'],
    target: 'node20',
    clean: true,
    sourcemap: true,
    dts: true,
    external: ['@deepseek-ai/cordis', '@deepseek-ai/dsh-tools', '@dshq/core'],
  },
  {
    entry: { client: 'src/client.tsx' },
    format: ['cjs'],
    target: 'es2022',
    clean: false,
    sourcemap: false,
    dts: false,
    // The DSH web client provides these from its own module registry.
    external: [
      'react',
      'react/jsx-runtime',
      'react-dom',
      '@deepseek-ai/cordis',
      '@deepseek-ai/dsh-client-ui-slots',
      '@deepseek-ai/dsh-client-store',
      '@deepseek-ai/dsh-client-ui-primitives',
    ],
    outExtension: () => ({ js: '.cjs' }),
  },
])
