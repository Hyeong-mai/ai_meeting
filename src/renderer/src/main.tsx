import { createRoot } from 'react-dom/client'
import { App } from './App'
import './styles.css'

// StrictMode 는 개발 중 effect 를 2회 실행 → 마이크 권한/모델 로딩이 이중 발생하므로 P2 에서는 끈다(D-009 관련).
createRoot(document.getElementById('root')!).render(<App />)
