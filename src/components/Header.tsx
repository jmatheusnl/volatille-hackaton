import type React from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { scrollToSection } from '../utils/scrollToSection'
import { useAuth } from '../auth/AuthContextState'
import './Header.css'

type HeaderProps = {
  onOpenLogin: () => void
}

export function Header({ onOpenLogin }: HeaderProps) {
  const location = useLocation()
  const navigate = useNavigate()
  const auth = useAuth()

  const isComoFiz = location.pathname.includes('/como-fiz')

  const handleBrandClick = (event: React.MouseEvent<HTMLAnchorElement>) => {
    event.preventDefault()
    if (location.pathname === '/') {
      scrollToSection('inicio')
    } else {
      navigate('/#inicio')
    }
  }

  const handleCatalogClick = (event: React.MouseEvent<HTMLAnchorElement>) => {
    event.preventDefault()
    if (location.pathname === '/') {
      scrollToSection('catalogo')
    } else {
      navigate('/#catalogo')
    }
  }

  return (
    <header className="site-header">
      <Link
        className="site-header__brand"
        to="/#inicio"
        onClick={handleBrandClick}
      >
        <img
          src={`${import.meta.env.BASE_URL}images/logo-simbolo.png`}
          alt=""
        />
        <span className="site-header__name">Volatille</span>
      </Link>
      <nav className="site-header__nav" aria-label="Principal">
        <a
          href="/#catalogo"
          className="site-header__nav-link"
          onClick={handleCatalogClick}
        >
          Catálogo
        </a>
        <Link
          to="/como-fiz"
          className={`site-header__nav-link ${isComoFiz ? 'site-header__nav-link--active' : ''}`}
        >
          Como fiz
        </Link>
        {auth.user ? (
          <div className="site-header__user">
            <span title={auth.user.email ?? auth.user.username}>
              {auth.user.email ?? auth.user.username}
            </span>
            <button type="button" onClick={() => void auth.logout()}>
              Sair
            </button>
          </div>
        ) : (
          <button
            type="button"
            className="site-header__login-btn"
            onClick={onOpenLogin}
          >
            Entrar
          </button>
        )}
      </nav>
    </header>
  )
}
