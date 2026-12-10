/* ===========================================================================
   sw.js — service worker do painel da Represa São Lourenço
   ---------------------------------------------------------------------------
   Faz duas coisas, e só:

     1. Permite instalar o painel como aplicativo no celular (um PWA precisa
        de um service worker registrado para o navegador oferecer a instalação).
     2. Guarda a última versão das páginas e dos dados, para que o painel
        continue abrindo e mostrando a última leitura conhecida quando não
        houver sinal — situação comum na margem da represa.

   NÃO faz: notificações push, sincronização em segundo plano, envio de
   qualquer dado para fora. Não há rastreamento.

   Estratégia de cache, por tipo de arquivo:

     - navegação (HTML)  → rede primeiro, cache como reserva.
       Garante que uma correção publicada no GitHub Pages apareça na próxima
       abertura com internet, em vez de ficar presa numa versão antiga.

     - data/ (json, csv) → rede primeiro, cache como reserva.
       Os números precisam ser os mais recentes; offline, mostra os últimos
       que foram baixados (a interface já exibe a data da leitura, então o
       usuário vê que é uma leitura antiga).

     - imagens, ícones   → cache primeiro, atualiza em segundo plano.
       Os painéis em images/ são imutáveis depois de gerados.

     - fontes e CDN      → cache primeiro. São versionados por URL.

   Ao mudar VERSAO, todo o cache antigo é descartado na ativação.
   =========================================================================== */

const VERSAO = 'represa-v1';
const CACHE_ESTATICO = `${VERSAO}-estatico`;
const CACHE_DADOS    = `${VERSAO}-dados`;

/* Páginas e recursos que valem a pena ter antes do primeiro uso offline.
   Mantido curto de propósito: se um item falhar, a instalação inteira falha. */
const PRECACHE = [
  './',
  './index.html',
  './indicadores.html',
  './macrofitas.html',
  './pwa.js',
  './manifest.json',
  /* O formulário de campo (campo.html) NÃO entra aqui de propósito: é de uso
     interno da equipe e não deve ser baixado para o aparelho de quem instala
     apenas o painel. Ele continua funcionando offline para quem o instalar
     diretamente — o próprio navegador o guarda ao ser aberto. */
  './pmpecsa.png',
  './icone-192.png',
  './icone-512.png',
  './apple-touch-icon.png',
  './favicon.ico',
];

/* Os arquivos de dados que as páginas realmente leem. Guardados já na
   instalação para que o painel abra com números na PRIMEIRA vez que ficar sem
   sinal — sem isto, a primeira visita busca os dados antes de o service worker
   assumir o controle, e nada fica guardado. */
const PRECACHE_DADOS = [
  './data/resumo.json',
  './data/represa.csv',
  './data/setores.geojson',
  './data/radar.csv',
  './data/alerta.json',
  './data/ultimo.json',
  './data/historico.csv',
  './data/passagens_30d.json',
  './data/imagens.json',
  './data/roi.geojson',
];

/* Hosts externos usados pelas páginas (fontes e bibliotecas de gráfico/mapa).
   São versionados na própria URL, então cache primeiro é seguro. */
const CDN = [
  'fonts.googleapis.com',
  'fonts.gstatic.com',
  'cdn.jsdelivr.net',
  'unpkg.com',
];

self.addEventListener('install', (evento) => {
  evento.waitUntil((async () => {
    const cache = await caches.open(CACHE_ESTATICO);
    /* addAll é tudo-ou-nada; adicionar um a um evita que um arquivo ausente
       (por exemplo campo.html num fork) impeça a instalação do service worker. */
    await Promise.all(PRECACHE.map(async (url) => {
      try { await cache.add(new Request(url, { cache: 'reload' })); }
      catch (e) { /* segue sem esse item */ }
    }));

    const dados = await caches.open(CACHE_DADOS);
    await Promise.all(PRECACHE_DADOS.map(async (url) => {
      try {
        const r = await fetch(url, { cache: 'reload' });
        if (r && r.ok) await dados.put(chaveDados(new Request(url)), r);
      } catch (e) { /* segue sem esse item */ }
    }));

    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (evento) => {
  evento.waitUntil((async () => {
    const nomes = await caches.keys();
    await Promise.all(
      nomes.filter((n) => !n.startsWith(VERSAO)).map((n) => caches.delete(n))
    );
    if (self.registration.navigationPreload) {
      try { await self.registration.navigationPreload.enable(); } catch (e) {}
    }
    await self.clients.claim();
  })());
});

self.addEventListener('message', (evento) => {
  const msg = evento.data;

  /* Troca imediata por uma versão nova do worker. */
  if (msg === 'pular-espera') { self.skipWaiting(); return; }

  /* Cada página pede para ser guardada quando é realmente aberta.
     Na primeira visita o documento é baixado antes de o service worker
     assumir o controle, então ele não passaria pelo cache — e a página só
     abriria offline a partir da terceira visita. Isto resolve, e resolve
     apenas para as páginas que a pessoa de fato usa: nada é baixado para o
     aparelho de quem nunca abriu aquela página. */
  if (msg && msg.tipo === 'guardar-pagina' && typeof msg.url === 'string') {
    evento.waitUntil((async () => {
      try {
        const u = new URL(msg.url, self.location.origin);
        if (u.origin !== self.location.origin) return;
        u.hash = '';
        const cache = await caches.open(CACHE_ESTATICO);
        const r = await fetch(u.toString(), { cache: 'reload' });
        if (r && r.ok) await cache.put(new Request(u.toString()), r);
      } catch (e) { /* sem rede agora; na próxima abertura tenta de novo */ }
    })());
  }
});

/* As páginas de macrófitas acrescentam ?<timestamp> às URLs de dados para
   furar o cache do navegador. Guardar e procurar sempre pela URL sem a query
   evita que cada recarregamento vire uma entrada nova e inútil no cache — e
   faz o modo offline encontrar o arquivo. */
function chaveDados(requisicao) {
  const u = new URL(requisicao.url);
  u.search = '';
  return new Request(u.toString(), { method: 'GET' });
}

function ehDados(url) {
  return url.pathname.includes('/data/') ||
         url.pathname.endsWith('.json') ||
         url.pathname.endsWith('.csv');
}

function ehImagem(url) {
  return /\.(png|jpe?g|webp|gif|svg|ico)$/i.test(url.pathname);
}

async function redePrimeiro(requisicao, nomeCache, reserva, normalizar) {
  const cache = await caches.open(nomeCache);
  const chave = normalizar ? chaveDados(requisicao) : requisicao;
  try {
    const resposta = await fetch(requisicao);
    if (resposta && resposta.ok) cache.put(chave, resposta.clone());
    return resposta;
  } catch (e) {
    const guardada = await cache.match(chave) ||
                     await cache.match(requisicao, { ignoreSearch: true });
    if (guardada) return guardada;
    if (reserva) {
      const r = await caches.match(reserva);
      if (r) return r;
    }
    throw e;
  }
}

async function cachePrimeiro(requisicao, nomeCache) {
  const cache = await caches.open(nomeCache);
  const guardada = await cache.match(requisicao);
  if (guardada) {
    /* revalida em segundo plano, sem segurar a resposta */
    fetch(requisicao).then((r) => {
      if (r && (r.ok || r.type === 'opaque')) cache.put(requisicao, r.clone());
    }).catch(() => {});
    return guardada;
  }
  const resposta = await fetch(requisicao);
  if (resposta && (resposta.ok || resposta.type === 'opaque')) {
    cache.put(requisicao, resposta.clone());
  }
  return resposta;
}

self.addEventListener('fetch', (evento) => {
  const req = evento.request;

  if (req.method !== 'GET') return;

  let url;
  try { url = new URL(req.url); } catch (e) { return; }

  if (url.protocol !== 'http:' && url.protocol !== 'https:') return;

  /* A API do GitHub (usada pelo formulário de campo para abrir a issue) nunca
     deve ser servida de cache. */
  if (url.hostname.endsWith('github.com')) return;

  const mesmaOrigem = url.origin === self.location.origin;

  if (req.mode === 'navigate') {
    evento.respondWith((async () => {
      try {
        const preload = await evento.preloadResponse;
        if (preload) {
          const cache = await caches.open(CACHE_ESTATICO);
          cache.put(req, preload.clone());
          return preload;
        }
      } catch (e) {}
      return redePrimeiro(req, CACHE_ESTATICO, './index.html');
    })());
    return;
  }

  if (mesmaOrigem && ehDados(url)) {
    evento.respondWith(redePrimeiro(req, CACHE_DADOS, null, true));
    return;
  }

  if (mesmaOrigem && ehImagem(url)) {
    evento.respondWith(cachePrimeiro(req, CACHE_ESTATICO));
    return;
  }

  if (mesmaOrigem) {
    evento.respondWith(cachePrimeiro(req, CACHE_ESTATICO));
    return;
  }

  if (CDN.includes(url.hostname)) {
    evento.respondWith(cachePrimeiro(req, CACHE_ESTATICO));
  }
});
