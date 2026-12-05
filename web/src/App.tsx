import { lazy, Suspense, useEffect } from 'react'
import { Route, Routes, useLocation } from 'react-router-dom'
import { ToastProvider, Spinner } from './components/ui'
import { CatalogProvider } from './lib/catalog'
import Home from './pages/Home'
import Book from './pages/Book'
import BookingPage from './pages/BookingPage'

const Admin = lazy(() => import('./admin/AdminApp'))

function ScrollTop() {
  const { pathname } = useLocation()
  useEffect(() => { window.scrollTo({ top: 0 }) }, [pathname])
  return null
}

export default function App() {
  return (
    <ToastProvider>
      <CatalogProvider>
        <ScrollTop />
        <Routes>
          <Route path="/" element={<Home />} />
          <Route path="/book/:slug" element={<Book />} />
          <Route path="/b/:token" element={<BookingPage />} />
          <Route path="/admin/*" element={
            <Suspense fallback={<div className="grid min-h-dvh place-items-center text-mist"><Spinner className="size-7" /></div>}>
              <Admin />
            </Suspense>
          } />
          <Route path="*" element={<Home />} />
        </Routes>
      </CatalogProvider>
    </ToastProvider>
  )
}
