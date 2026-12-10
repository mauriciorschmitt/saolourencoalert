/* ===========================================================================
   pwa.js — instalação no celular
   ---------------------------------------------------------------------------
   Duas responsabilidades:

     1. Registrar o service worker (sw.js), que é o que permite ao navegador
        oferecer a instalação e o que guarda a última leitura para consulta
        sem sinal.

     2. Mostrar um botão "Instalar no celular" quando o navegador avisar que a
        instalação é possível (evento beforeinstallprompt). No iPhone e no iPad
        esse evento não existe — o Safari exige que a pessoa use o menu
        Compartilhar — então ali o botão abre um aviso com o passo a passo.

   O botão é criado por JavaScript e preso ao <body>, não ao conteúdo da
   página: o painel redesenha o próprio miolo a cada carregamento de dados e
   apagaria um botão que estivesse lá dentro.

   Estilos próprios, sem depender das variáveis de cor de cada página, porque
   este mesmo arquivo é usado pelo painel, pela página de índices, pela de
   macrófitas e pelo formulário de campo, que têm paletas diferentes.
   =========================================================================== */

(function () {
  'use strict';

  if (!('serviceWorker' in navigator)) return;

  /* ---- 1. registro do service worker ------------------------------------ */

  window.addEventListener('load', function () {
    navigator.serviceWorker.register('sw.js').then(function () {
      /* Pede ao service worker que guarde ESTA página. Na primeira visita o
         documento chega antes de o worker assumir o controle, então ele não
         passaria pelo cache sozinho. Assim cada página fica disponível
         offline depois de aberta uma vez — e só as que a pessoa abriu. */
      return navigator.serviceWorker.ready;
    }).then(function (registro) {
      var alvo = registro && (registro.active || navigator.serviceWorker.controller);
      if (alvo) {
        alvo.postMessage({ tipo: 'guardar-pagina', url: location.href });
      }
    }).catch(function () {
      /* Sem service worker o painel funciona normalmente: só não instala
         nem abre offline. Não vale incomodar o usuário com isso. */
    });
  });

  /* ---- 2. estado ---------------------------------------------------------*/

  var CHAVE_DISPENSA = 'pwa-dispensado-ate';
  var DIAS_DISPENSA = 30;

  var promptAdiado = null;
  var botao = null;
  var painelIOS = null;

  function jaInstalado() {
    try {
      if (window.matchMedia('(display-mode: standalone)').matches) return true;
      if (window.matchMedia('(display-mode: minimal-ui)').matches) return true;
    } catch (e) {}
    return navigator.standalone === true;   /* Safari iOS */
  }

  function ehIOS() {
    var ua = navigator.userAgent || '';
    if (/iPhone|iPad|iPod/i.test(ua)) return true;
    /* iPadOS 13+ se identifica como Macintosh, mas tem toque */
    return /Macintosh/.test(ua) && navigator.maxTouchPoints > 1;
  }

  function ehSafari() {
    var ua = navigator.userAgent || '';
    return /Safari/i.test(ua) && !/CriOS|FxiOS|EdgiOS|OPiOS|Chrome|Android/i.test(ua);
  }

  function dispensado() {
    try {
      var ate = parseInt(localStorage.getItem(CHAVE_DISPENSA) || '0', 10);
      return Number.isFinite(ate) && Date.now() < ate;
    } catch (e) { return false; }
  }

  function dispensar() {
    try {
      localStorage.setItem(CHAVE_DISPENSA,
        String(Date.now() + DIAS_DISPENSA * 86400000));
    } catch (e) {}
  }

  /* ---- 3. estilos --------------------------------------------------------*/

  function injetarEstilos() {
    if (document.getElementById('pwa-estilo')) return;
    var s = document.createElement('style');
    s.id = 'pwa-estilo';
    s.textContent = [
      '.pwa-barra{position:fixed;right:16px;bottom:16px;z-index:9000;',
      '  display:flex;align-items:center;gap:6px;font-size:14.5px;',
      '  font-family:inherit;animation:pwa-sobe .28s ease-out both}',
      '@keyframes pwa-sobe{from{opacity:0;transform:translateY(10px)}',
      '  to{opacity:1;transform:none}}',
      '.pwa-botao{appearance:none;cursor:pointer;border:1px solid #12303A;',
      '  background:#12303A;color:#F2F7F6;font:inherit;font-weight:600;',
      '  padding:11px 17px;border-radius:999px;display:flex;align-items:center;',
      '  gap:9px;box-shadow:0 6px 20px rgba(10,30,38,.26);line-height:1}',
      '.pwa-botao:hover{background:#1B4454;border-color:#1B4454}',
      '.pwa-botao:focus-visible{outline:2px solid #2A6B8C;outline-offset:3px}',
      '.pwa-botao svg{flex:none}',
      '.pwa-fechar{appearance:none;cursor:pointer;border:1px solid transparent;',
      '  background:rgba(18,48,58,.08);color:#12303A;font:inherit;width:30px;',
      '  height:30px;border-radius:999px;line-height:1;font-size:17px;',
      '  display:flex;align-items:center;justify-content:center}',
      '.pwa-fechar:hover{background:rgba(18,48,58,.17)}',
      '.pwa-fechar:focus-visible{outline:2px solid #2A6B8C;outline-offset:2px}',
      '.pwa-fundo{position:fixed;inset:0;z-index:9100;background:rgba(8,22,28,.55);',
      '  display:flex;align-items:flex-end;justify-content:center;padding:18px}',
      '@media (min-width:640px){.pwa-fundo{align-items:center}}',
      '.pwa-caixa{background:#fff;color:#12303A;border-radius:16px;padding:24px;',
      '  max-width:420px;width:100%;box-shadow:0 20px 60px rgba(8,22,28,.4);',
      '  animation:pwa-sobe .25s ease-out both}',
      '.pwa-caixa h2{margin:0 0 10px;font-size:19px;font-weight:600}',
      '.pwa-caixa p{margin:0 0 14px;font-size:14.5px;line-height:1.55;color:#2E4A53}',
      '.pwa-caixa ol{margin:0 0 18px;padding-left:20px;font-size:14.5px;line-height:1.75}',
      '.pwa-caixa ol b{font-weight:600}',
      '.pwa-ok{appearance:none;cursor:pointer;border:none;background:#12303A;',
      '  color:#F2F7F6;font:inherit;font-weight:600;padding:11px 18px;',
      '  border-radius:8px;width:100%}',
      '.pwa-ok:hover{background:#1B4454}',
      '@media (prefers-color-scheme:dark){',
      '  .pwa-botao{background:#5AA3C4;border-color:#5AA3C4;color:#07191F}',
      '  .pwa-botao:hover{background:#7CBCD8;border-color:#7CBCD8}',
      '  .pwa-fechar{background:rgba(228,236,234,.14);color:#E4ECEA}',
      '  .pwa-fechar:hover{background:rgba(228,236,234,.26)}',
      '  .pwa-caixa{background:#132930;color:#E4ECEA}',
      '  .pwa-caixa p{color:#9FB4BA}',
      '  .pwa-ok{background:#5AA3C4;color:#07191F}',
      '  .pwa-ok:hover{background:#7CBCD8}}',
      '@media print{.pwa-barra,.pwa-fundo{display:none!important}}'
    ].join('');
    document.head.appendChild(s);
  }

  /* ---- 4. botão ----------------------------------------------------------*/

  var ICONE =
    '<svg width="17" height="17" viewBox="0 0 24 24" fill="none" ' +
    'stroke="currentColor" stroke-width="2.1" stroke-linecap="round" ' +
    'stroke-linejoin="round" aria-hidden="true">' +
    '<path d="M12 3v12"/><path d="m7 11 5 5 5-5"/>' +
    '<path d="M4 20h16"/></svg>';

  function mostrarBotao(aoClicar) {
    if (botao || jaInstalado() || dispensado()) return;
    injetarEstilos();

    botao = document.createElement('div');
    botao.className = 'pwa-barra';

    var b = document.createElement('button');
    b.type = 'button';
    b.className = 'pwa-botao';
    b.innerHTML = ICONE + '<span>Instalar no celular</span>';
    b.addEventListener('click', aoClicar);

    var x = document.createElement('button');
    x.type = 'button';
    x.className = 'pwa-fechar';
    x.setAttribute('aria-label', 'Dispensar o convite para instalar');
    x.textContent = '×';
    x.addEventListener('click', function () {
      dispensar();
      esconderBotao();
    });

    botao.appendChild(b);
    botao.appendChild(x);
    document.body.appendChild(botao);
  }

  function esconderBotao() {
    if (botao && botao.parentNode) botao.parentNode.removeChild(botao);
    botao = null;
  }

  /* ---- 5. caminho padrão: Android, Chrome, Edge, desktop ----------------- */

  window.addEventListener('beforeinstallprompt', function (e) {
    e.preventDefault();
    promptAdiado = e;
    mostrarBotao(function () {
      if (!promptAdiado) return;
      promptAdiado.prompt();
      promptAdiado.userChoice.then(function (escolha) {
        if (escolha && escolha.outcome === 'dismissed') dispensar();
        promptAdiado = null;
        esconderBotao();
      }).catch(function () {
        promptAdiado = null;
        esconderBotao();
      });
    });
  });

  window.addEventListener('appinstalled', function () {
    promptAdiado = null;
    esconderBotao();
    try { localStorage.removeItem(CHAVE_DISPENSA); } catch (e) {}
  });

  /* ---- 6. iPhone e iPad: instrução manual -------------------------------- */

  function abrirPainelIOS() {
    if (painelIOS) return;
    injetarEstilos();

    painelIOS = document.createElement('div');
    painelIOS.className = 'pwa-fundo';
    painelIOS.setAttribute('role', 'dialog');
    painelIOS.setAttribute('aria-modal', 'true');
    painelIOS.setAttribute('aria-label', 'Como instalar no iPhone ou iPad');

    var navegadorErrado = !ehSafari();
    painelIOS.innerHTML =
      '<div class="pwa-caixa">' +
        '<h2>Instalar no iPhone ou iPad</h2>' +
        (navegadorErrado
          ? '<p>No iPhone e no iPad, só o <b>Safari</b> instala páginas na tela ' +
            'de início. Abra este endereço no Safari e repita os passos abaixo.</p>'
          : '<p>O Safari não tem botão automático de instalação. São três toques:</p>') +
        '<ol>' +
          '<li>Toque em <b>Compartilhar</b> (o quadrado com a seta para cima, ' +
            'na barra inferior).</li>' +
          '<li>Role a lista e toque em <b>Adicionar à Tela de Início</b>.</li>' +
          '<li>Toque em <b>Adicionar</b>, no canto superior direito.</li>' +
        '</ol>' +
        '<button type="button" class="pwa-ok">Entendi</button>' +
      '</div>';

    function fechar() {
      if (painelIOS && painelIOS.parentNode) {
        painelIOS.parentNode.removeChild(painelIOS);
      }
      painelIOS = null;
      document.removeEventListener('keydown', aoTeclar);
    }
    function aoTeclar(e) { if (e.key === 'Escape') fechar(); }

    painelIOS.addEventListener('click', function (e) {
      if (e.target === painelIOS) fechar();
    });
    painelIOS.querySelector('.pwa-ok').addEventListener('click', function () {
      dispensar();
      fechar();
      esconderBotao();
    });
    document.addEventListener('keydown', aoTeclar);

    document.body.appendChild(painelIOS);
    painelIOS.querySelector('.pwa-ok').focus();
  }

  if (ehIOS() && !jaInstalado()) {
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', function () {
        mostrarBotao(abrirPainelIOS);
      });
    } else {
      mostrarBotao(abrirPainelIOS);
    }
  }
})();
