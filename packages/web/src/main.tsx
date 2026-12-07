import React from 'react'
import ReactDOM from 'react-dom/client'
import App from './App'
import { ToastProvider } from './components/Toaster'
import { initViewportScale } from './lib/viewport'
import './index.css'

// 旧版本把「顶部/侧边」固定值写进了 dshq.navLayout；嵌入 DSH 后这个固定值会
// 压过宿主侧栏判断。迁移一次，让默认回到跟随宿主，之后用户再手动切换仍会保存。
try {
  if (localStorage.getItem('dshq.navReset.v2') !== '1') {
    localStorage.removeItem('dshq.navLayout')
    localStorage.setItem('dshq.navReset.v2', '1')
  }
} catch {
  // localStorage 不可用时忽略
}

initViewportScale()

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <ToastProvider>
      <App />
    </ToastProvider>
  </React.StrictMode>,
)
