/**
 * Set this to where your installers are hosted.
 * For GitHub Releases, use:
 *   https://github.com/<ORG>/<REPO>/releases/latest/download
 */
const RELEASE_BASE_URL = 'https://github.com/billyphosly4/law-firm-system/releases/latest/download';

function fileUrl(file) {
  if (!RELEASE_BASE_URL) return '#';
  return RELEASE_BASE_URL.replace(/\/$/, '') + '/' + encodeURIComponent(file);
}

function init() {
  const hasLinks = Boolean(RELEASE_BASE_URL);
  const notice = document.getElementById('config-notice');
  if (!hasLinks && notice) notice.classList.add('show');

  document.querySelectorAll('[data-file]').forEach((el) => {
    const file = el.getAttribute('data-file');
    if (!file) return;
    el.setAttribute('href', fileUrl(file));
    if (!hasLinks) {
      el.classList.add('disabled');
      el.setAttribute('aria-disabled', 'true');
      el.addEventListener('click', (e) => e.preventDefault());
    } else {
      // Direct download hint
      el.setAttribute('rel', 'noopener');
    }
  });
}

init();
