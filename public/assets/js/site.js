(() => {
  'use strict';

  const state = { products: [], settings: {}, filter: 'all' };
  const $ = selector => document.querySelector(selector);
  const $$ = selector => [...document.querySelectorAll(selector)];

  const menuButton = $('.menu-button');
  const menu = $('.main-menu');
  const dialog = $('#order-dialog');
  const orderForm = $('#order-form');
  const cakeSelect = $('#cake-select');
  const cakeNameInput = $('#cake-name');
  const formMessage = $('#form-message');

  function setText(selector, value) {
    const element = $(selector);
    if (element && value) element.textContent = value;
  }

  function phoneHref(phone) {
    return `tel:${String(phone || '').replace(/[^\d+]/g, '')}`;
  }

  function formatPrice(value) {
    return `৳${new Intl.NumberFormat('bn-BD').format(Number(value) || 0)} থেকে`;
  }

  function closeMenu() {
    menu?.classList.remove('open');
    menuButton?.classList.remove('active');
    menuButton?.setAttribute('aria-expanded', 'false');
  }

  menuButton?.addEventListener('click', () => {
    const open = !menu.classList.contains('open');
    menu.classList.toggle('open', open);
    menuButton.classList.toggle('active', open);
    menuButton.setAttribute('aria-expanded', String(open));
  });
  menu?.querySelectorAll('a').forEach(link => link.addEventListener('click', closeMenu));

  function applySettings(settings) {
    state.settings = settings;
    setText('#hero-title', settings.heroTitle);
    setText('#hero-subtitle', settings.heroSubtitle);
    setText('#top-notice', settings.notice || settings.serviceArea);
    setText('#site-notice', settings.notice);
    setText('#service-area', settings.serviceArea);
    setText('#business-address', settings.address);
    setText('#phone-text', settings.phone);
    setText('#email-text', settings.email);

    const phoneLink = $('#phone-link');
    const mobileCall = $('#mobile-call');
    const emailLink = $('#email-link');
    const whatsappLink = $('#whatsapp-link');
    if (phoneLink) phoneLink.href = phoneHref(settings.phone);
    if (mobileCall) mobileCall.href = phoneHref(settings.phone);
    if (emailLink) emailLink.href = `mailto:${settings.email}`;
    if (whatsappLink) whatsappLink.href = `https://wa.me/${String(settings.whatsapp || '').replace(/\D/g, '')}`;

    const map = $('#map-frame');
    if (map && settings.mapEmbedUrl) map.src = settings.mapEmbedUrl;
  }

  function createProductCard(product) {
    const card = document.createElement('article');
    card.className = 'product-card';
    card.dataset.category = product.category;

    const imageWrap = document.createElement('div');
    imageWrap.className = 'product-image';
    const image = document.createElement('img');
    image.src = product.imageUrl;
    image.alt = product.name;
    image.loading = 'lazy';
    image.decoding = 'async';
    imageWrap.append(image);
    if (product.featured) {
      const badge = document.createElement('span');
      badge.className = 'featured-badge';
      badge.textContent = 'Popular';
      imageWrap.append(badge);
    }

    const body = document.createElement('div');
    body.className = 'product-body';
    const top = document.createElement('div');
    top.className = 'product-top';
    const category = document.createElement('span');
    category.textContent = product.category;
    const price = document.createElement('strong');
    price.textContent = formatPrice(product.price);
    top.append(category, price);

    const title = document.createElement('h3');
    title.textContent = product.name;
    const description = document.createElement('p');
    description.textContent = product.description || 'আপনার পছন্দ অনুযায়ী কাস্টমাইজ করা যাবে।';
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'product-order';
    button.textContent = 'এই কেক অর্ডার করুন';
    button.addEventListener('click', () => openOrder(product.id));

    body.append(top, title, description, button);
    card.append(imageWrap, body);
    return card;
  }

  function renderProducts() {
    const grid = $('#product-grid');
    if (!grid) return;
    grid.replaceChildren();
    const visible = state.filter === 'all'
      ? state.products
      : state.products.filter(product => product.category === state.filter);

    if (!visible.length) {
      const empty = document.createElement('div');
      empty.className = 'load-error';
      empty.textContent = 'এই category-তে এখন কোনো কেক নেই।';
      grid.append(empty);
      return;
    }
    visible.forEach(product => grid.append(createProductCard(product)));
  }

  function renderFilters() {
    const wrapper = $('#category-filters');
    if (!wrapper) return;
    wrapper.replaceChildren();
    const categories = ['all', ...new Set(state.products.map(product => product.category))];
    categories.forEach(category => {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = `filter-pill${category === state.filter ? ' active' : ''}`;
      button.dataset.filter = category;
      button.textContent = category === 'all' ? 'সব' : category;
      button.addEventListener('click', () => {
        state.filter = category;
        renderFilters();
        renderProducts();
      });
      wrapper.append(button);
    });
  }

  function populateCakeSelect() {
    if (!cakeSelect) return;
    cakeSelect.replaceChildren();
    const first = new Option('কেক বেছে নিন', '');
    first.disabled = true;
    first.selected = true;
    cakeSelect.add(first);
    cakeSelect.add(new Option('নিজস্ব Custom Cake', 'custom'));
    state.products.forEach(product => cakeSelect.add(new Option(`${product.name} — ${formatPrice(product.price)}`, product.id)));
  }

  function openOrder(productId = '') {
    closeMenu();
    if (!dialog) return;
    if (productId && state.products.some(product => product.id === productId)) cakeSelect.value = productId;
    else if (!cakeSelect.value) cakeSelect.value = 'custom';
    syncCakeName();
    if (typeof dialog.showModal === 'function') dialog.showModal();
    else dialog.setAttribute('open', '');
    document.body.classList.add('dialog-open');
    setTimeout(() => orderForm?.querySelector('input')?.focus(), 100);
  }

  function closeOrder() {
    if (!dialog) return;
    if (typeof dialog.close === 'function' && dialog.open) dialog.close();
    else dialog.removeAttribute('open');
    document.body.classList.remove('dialog-open');
  }

  function syncCakeName() {
    const product = state.products.find(item => item.id === cakeSelect?.value);
    if (cakeNameInput) cakeNameInput.value = product?.name || 'Custom Cake';
  }

  $$('.js-order').forEach(button => button.addEventListener('click', () => openOrder()));
  $('#dialog-close')?.addEventListener('click', closeOrder);
  cakeSelect?.addEventListener('change', syncCakeName);
  dialog?.addEventListener('click', event => {
    if (event.target === dialog) closeOrder();
  });
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape') document.body.classList.remove('dialog-open');
  });

  async function submitOrder(event) {
    event.preventDefault();
    if (!orderForm?.reportValidity()) return;
    syncCakeName();
    const submit = orderForm.querySelector('.submit-order');
    const originalText = submit.textContent;
    submit.disabled = true;
    submit.textContent = 'অর্ডার save হচ্ছে…';
    formMessage.textContent = '';
    formMessage.classList.remove('success');

    const form = new FormData(orderForm);
    const payload = Object.fromEntries(form.entries());
    if (payload.cakeId === 'custom') payload.cakeId = '';

    try {
      const response = await fetch('/api/orders', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'অর্ডার save হয়নি।');
      formMessage.textContent = `Order ${result.orderId} save হয়েছে। WhatsApp খুলছে…`;
      formMessage.classList.add('success');
      if (result.whatsappUrl) {
        setTimeout(() => { window.location.href = result.whatsappUrl; }, 550);
      } else {
        submit.disabled = false;
        submit.textContent = originalText;
      }
    } catch (error) {
      formMessage.textContent = error.message || 'Network সমস্যা হয়েছে। আবার চেষ্টা করুন।';
      submit.disabled = false;
      submit.textContent = originalText;
    }
  }
  orderForm?.addEventListener('submit', submitOrder);

  async function loadSite() {
    $('#load-error').hidden = true;
    try {
      const response = await fetch('/api/public', { headers: { Accept: 'application/json' } });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Data load failed');
      state.products = Array.isArray(data.products) ? data.products : [];
      applySettings(data.settings || {});
      renderFilters();
      renderProducts();
      populateCakeSelect();
    } catch (error) {
      console.error(error);
      $('#product-grid').replaceChildren();
      $('#load-error').hidden = false;
    }
  }

  $('#retry-load')?.addEventListener('click', loadSite);
  const dateInput = orderForm?.querySelector('input[type="date"]');
  if (dateInput) {
    const now = new Date();
    now.setMinutes(now.getMinutes() - now.getTimezoneOffset());
    dateInput.min = now.toISOString().slice(0, 10);
  }
  $('#year').textContent = new Date().getFullYear();

  const observer = 'IntersectionObserver' in window
    ? new IntersectionObserver(entries => entries.forEach(entry => {
        if (entry.isIntersecting) {
          entry.target.classList.add('visible');
          observer.unobserve(entry.target);
        }
      }), { threshold: .12 })
    : null;
  $$('.reveal').forEach(element => observer ? observer.observe(element) : element.classList.add('visible'));

  loadSite();
})();
