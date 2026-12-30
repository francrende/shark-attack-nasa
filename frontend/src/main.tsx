import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { MotionConfig } from 'motion/react'
import { Toaster } from '@/components/ui/sonner'
import './index.css'
import App from './App.tsx'
import { LimiteDeError } from './components/LimiteDeError'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <MotionConfig reducedMotion="user">
      <LimiteDeError>
        <App />
      </LimiteDeError>
      <Toaster />
    </MotionConfig>
  </StrictMode>,
)
