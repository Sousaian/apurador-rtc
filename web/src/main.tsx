import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App'
import './estilo.css'

const raiz = document.getElementById('root')
if (raiz) {
  createRoot(raiz).render(
    <StrictMode>
      <App />
    </StrictMode>,
  )
}
