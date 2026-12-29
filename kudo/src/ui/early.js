// 画面が出る前に、PC の明るさの設定（ライト・ダーク）を当てる
const dark = matchMedia('(prefers-color-scheme: dark)');
const apply = () => { document.documentElement.dataset.theme = dark.matches ? 'dark' : 'light'; };
apply();
dark.addEventListener('change', apply);
