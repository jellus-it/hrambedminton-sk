import { Link } from 'react-router';
import { useTranslation } from 'react-i18next';
import { ROUTES } from '../constants';

export default function Footer() {
  const { i18n, t } = useTranslation('', { keyPrefix: 'components.footer' });
  const routePrefix = `/${t('prefix', { keyPrefix: 'routes' })}`;
  const routes = ROUTES[i18n.language as keyof typeof ROUTES];

  return (
    <footer className="dark:bg-gray-900">
      <div className="mx-auto w-full p-4 py-6 lg:py-8">
        <hr className="my-6 border-gray-200 sm:mx-auto dark:border-gray-700 lg:my-8" />
        <div className="md:flex md:justify-between">
          <div className="mb-6 md:mb-0">
            <a href="https://hrambedminton.sk/" className="flex items-center">
              <img src="/favicon.png" width="auto" height={40} className="h-10 me-3" alt="HramBedminton.sk logo" />
              <span className="self-center text-2xl font-semibold whitespace-nowrap dark:text-white">
                HramBedminton.sk
              </span>
            </a>
            <p className="mt-4 text-sm text-gray-500 dark:text-gray-400">{import.meta.env.VITE_APP_VERSION}</p>
            <p className="mt-2 text-sm text-gray-500 dark:text-gray-400">{new Date().getFullYear()}</p>
            <p className="mt-2" style={{ fontSize: '0.9rem' }}>
              {t('description')}
            </p>
          </div>
          <div className="grid grid-cols-2 gap-8 sm:gap-6">
            <div className="px-5">
              <h2 className="mb-6 text-sm font-semibold text-gray-900 uppercase dark:text-white">{t('links')}</h2>
              <ul className="text-gray-500 dark:text-gray-400 font-medium">
                <li className="mb-4">
                  <Link
                    className="nav-link text-light"
                    to={`${routePrefix}${routes.home}`}
                    data-tracking-id="footer_link_home_click"
                  >
                    {t('home')}
                  </Link>
                </li>
                <li className="mb-4">
                  <Link
                    className="nav-link text-light"
                    to={`${routePrefix}${routes.signUp}`}
                    data-tracking-id="footer_link_register_click"
                  >
                    {t('register')}
                  </Link>
                </li>
                <li className="mb-4">
                  <Link
                    className="nav-link text-light"
                    to={`${routePrefix}${routes.mcp}`}
                    data-tracking-id="footer_link_mcp_click"
                  >
                    {t('mcp')}
                  </Link>
                </li>
                <li className="mb-4">
                  <Link
                    className="nav-link text-light"
                    to={`${routePrefix}${routes.privacyPolicy}`}
                    data-tracking-id="footer_link_privacypolicy_click"
                  >
                    {t('privacyPolicy')}
                  </Link>
                </li>
              </ul>
            </div>
            <div className="px-5">
              <h2 className="mb-6 text-sm font-semibold text-gray-900 uppercase dark:text-white">{t('contact')}</h2>
              <ul className="text-gray-500 dark:text-gray-400 font-medium">
                <li>
                  <a
                    className="nav-link text-light"
                    href="mailto:matej@jellus.it"
                    data-tracking-id="footer_link_email_click"
                  >
                    matej@jellus.it
                  </a>
                </li>
              </ul>
            </div>
          </div>
        </div>
      </div>
    </footer>
  );
}
