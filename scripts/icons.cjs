// Erzeugt die PNG-Symbole aus public/icon.svg. Benötigt Playwright: node scripts/icons.cjs
const { chromium } = require('playwright');
const { readFileSync } = require('node:fs');
(async () => {
  const browser = await chromium.launch();
  for (const size of [180, 192, 512]) {
    const page = await browser.newPage({ viewport: { width: size, height: size } });
    await page.setContent(`<style>*{margin:0}svg{display:block;width:100vw;height:100vh}</style>${readFileSync('public/icon.svg', 'utf8')}`);
    await page.screenshot({ path: `public/icon-${size}.png` });
  }
  await browser.close();
})();
