import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'

// https://vitejs.dev/config/
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), 'VITE_')
  for (const [name, value] of Object.entries(env)) {
    if (!value) continue
    if (name.includes('SERVICE_ROLE') || value.startsWith('sb_secret_') ||
        (name === 'VITE_SUPABASE_PUBLISHABLE_KEY' && !value.startsWith('sb_publishable_'))) {
      throw new Error('Use only a Supabase publishable key in the frontend environment.')
    }
  }
  return { plugins: [react()] }
})
