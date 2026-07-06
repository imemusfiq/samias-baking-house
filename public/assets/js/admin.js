(() => {
  'use strict';

  const state = {
    products: [],
    categories: [],
    orders: [],
    statuses: [],
    orderFilter: 'all',
    currentTab: 'products',
    editingProduct: null
  };

  const $ = selector => document.querySelector(selector);
  const $$ = selector => [...document.querySelectorAll(selector)];
  const loginScreen = $('#login-screen');
  const adminApp = $('#admin-app');
  const productDialog = $('#product-dialog');
  const productForm = $('#product-form');
  const toast = $('#toast');
  let toastTimer;

  function showToast(message, type = 'success') {
    clearTimeout(toastTimer);
    toast.textContent = message;
    toast.className = `toast show${type === 'error' ? ' error' : ''}`;
    toastTimer = setTimeout(() => { toast.className = 'toast'; }, 3200);
  }

  async function api(path, options = {}) {
    const response = await fetch(path, {
      credentials: 'same-origin',
      headers: { Accept: 'application/json', ...(options.headers || {}) },
      ...options
    });
    let data = null;
    try { data = await response.json(); } catch { data = {}; }
    if (response.status === 401 && path !== '/api/auth/login') {
      showLogin();
      throw new Error('Session শেষ হয়েছে। আবার login করুন।');
    }
    if (!response.ok) throw new Error(data.error || `Request failed (${response.status})`);
    return data;
  }

  function showLogin() {
    loginScreen.hidden = false;
    adminApp.hidden = true;
    productDialog?.close?.();
  }

  function showApp() {
    loginScreen.hidden = true;
    adminApp.hidden = false;
  }

  async function checkSession() {
    try {
      await api('/api/auth/session');
      showApp();
      await loadProducts();
    } catch {
      showLogin();
    }
  }

  $('#login-form')?.addEventListener('submit', async event => {
    event.preventDefault();
    const form = event.currentTarget;
    const alert = $('#login-alert');
    const button = form.querySelector('button[type="submit"]');
    alert.textContent = '';
    button.disabled = true;
    button.textContent = 'Login হচ্ছে…';
    try {
      const data = Object.fromEntries(new FormData(form));
      await api('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(data)
      });
      form.reset();
      showApp();
      await loadProducts();
    } catch (error) {
      alert.textContent = error.message;
    } finally {
      button.disabled = false;
      button.textContent = 'Login';
    }
  });

  $('#logout-button')?.addEventListener('click', async () => {
    try { await api('/api/auth/logout', { method: 'POST' }); } catch { /* session may already be gone */ }
    showLogin();
  });

  function switchTab(tabName) {
    state.currentTab = tabName;
    $$('.tab-button').forEach(button => button.classList.toggle('active', button.dataset.tab === tabName));
    $$('.panel').forEach(panel => panel.classList.toggle('active', panel.dataset.panel === tabName));
    window.scrollTo({ top: 0, behavior: 'smooth' });
    if (tabName === 'orders') loadOrders();
    if (tabName === 'settings') loadSettings();
  }
  $$('.tab-button').forEach(button => button.addEventListener('click', () => switchTab(button.dataset.tab)));

  function formatPrice(value) {
    return `৳${new Intl.NumberFormat('bn-BD').format(Number(value) || 0)}`;
  }

  function formatDate(value) {
    if (!value) return '—';
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return value;
    return new Intl.DateTimeFormat('bn-BD', { dateStyle: 'medium', timeStyle: 'short' }).format(date);
  }

  function makeButton(text, className, handler) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = className;
    button.textContent = text;
    button.addEventListener('click', handler);
    return button;
  }

  function renderProductStats() {
    const wrapper = $('#product-stats');
    const active = state.products.filter(item => item.active).length;
    const featured = state.products.filter(item => item.featured).length;
    wrapper.replaceChildren();
    [
      ['মোট কেক', state.products.length],
      ['Website-এ', active],
      ['Featured', featured]
    ].forEach(([label, value]) => {
      const card = document.createElement('div');
      card.className = 'stat-card';
      const span = document.createElement('span');
      span.textContent = label;
      const strong = document.createElement('strong');
      strong.textContent = value;
      card.append(span, strong);
      wrapper.append(card);
    });
  }

  function renderProducts() {
    renderProductStats();
    const grid = $('#admin-product-grid');
    grid.replaceChildren();
    if (!state.products.length) {
      const empty = document.createElement('div');
      empty.className = 'empty-card';
      empty.textContent = 'এখনো কোনো কেক নেই। “নতুন কেক” বাটনে চাপুন।';
      grid.append(empty);
      return;
    }

    state.products.forEach(product => {
      const card = document.createElement('article');
      card.className = 'admin-product-card';
      const imageWrap = document.createElement('div');
      imageWrap.className = 'admin-product-image';
      const image = document.createElement('img');
      image.src = product.imageUrl;
      image.alt = product.name;
      image.loading = 'lazy';
      const status = document.createElement('span');
      status.className = `status-dot${product.active ? '' : ' off'}`;
      status.textContent = product.active ? 'Live' : 'Hidden';
      imageWrap.append(image, status);

      const body = document.createElement('div');
      body.className = 'admin-product-body';
      const meta = document.createElement('div');
      meta.className = 'admin-product-meta';
      const category = document.createElement('span');
      category.textContent = product.category;
      const price = document.createElement('strong');
      price.textContent = formatPrice(product.price);
      meta.append(category, price);
      const title = document.createElement('h3');
      title.textContent = product.name;
      const description = document.createElement('p');
      description.textContent = product.description || 'Description নেই';
      const actions = document.createElement('div');
      actions.className = 'card-actions';
      actions.append(
        makeButton('Edit', 'ghost-button', () => openProductDialog(product)),
        makeButton('Delete', 'danger-button', () => deleteProduct(product))
      );
      body.append(meta, title, description, actions);
      card.append(imageWrap, body);
      grid.append(card);
    });
  }

  async function loadProducts() {
    const grid = $('#admin-product-grid');
    if (grid && !state.products.length) grid.innerHTML = '<div class="admin-skeleton"></div><div class="admin-skeleton"></div>';
    try {
      const data = await api('/api/admin/products');
      state.products = data.products || [];
      state.categories = data.categories || [];
      renderProducts();
    } catch (error) {
      if (grid) {
        grid.replaceChildren();
        const empty = document.createElement('div');
        empty.className = 'empty-card';
        empty.textContent = error.message;
        grid.append(empty);
      }
    }
  }

  function fillCategoryOptions(selected = '') {
    const select = productForm.elements.category;
    select.replaceChildren();
    const categories = [...new Set([...state.categories, selected].filter(Boolean))];
    categories.forEach(category => select.add(new Option(category, category, false, category === selected)));
  }

  function setImagePreview(url = '') {
    const preview = $('#image-preview');
    preview.replaceChildren();
    if (url) {
      const img = document.createElement('img');
      img.src = url;
      img.alt = 'Cake preview';
      preview.append(img);
    } else {
      const span = document.createElement('span');
      span.textContent = 'কেকের ছবি';
      preview.append(span);
    }
  }

  function openProductDialog(product = null) {
    state.editingProduct = product;
    productForm.reset();
    $('#product-alert').textContent = '';
    productForm.elements.id.value = product?.id || '';
    productForm.elements.name.value = product?.name || '';
    productForm.elements.price.value = product?.price ?? '';
    productForm.elements.sortOrder.value = product?.sortOrder ?? (state.products.length + 1) * 10;
    productForm.elements.description.value = product?.description || '';
    productForm.elements.featured.checked = Boolean(product?.featured);
    productForm.elements.active.checked = product ? Boolean(product.active) : true;
    fillCategoryOptions(product?.category || state.categories[0] || 'Birthday Cake');
    setImagePreview(product?.imageUrl || '');
    $('#product-form-title').textContent = product ? 'কেকের তথ্য পরিবর্তন' : 'নতুন কেক যোগ করুন';
    productForm.elements.image.required = !product;
    productDialog.showModal();
    document.body.classList.add('modal-open');
  }

  function closeProductDialog() {
    if (productDialog.open) productDialog.close();
    document.body.classList.remove('modal-open');
  }
  $('#add-product')?.addEventListener('click', () => openProductDialog());
  $('#product-dialog-close')?.addEventListener('click', closeProductDialog);
  productDialog?.addEventListener('click', event => { if (event.target === productDialog) closeProductDialog(); });

  function loadImage(file) {
    return new Promise((resolve, reject) => {
      const url = URL.createObjectURL(file);
      const image = new Image();
      image.onload = () => { URL.revokeObjectURL(url); resolve(image); };
      image.onerror = () => { URL.revokeObjectURL(url); reject(new Error('ছবিটি পড়া যায়নি।')); };
      image.src = url;
    });
  }

  async function compressImage(file) {
    if (!file) return null;
    const image = await loadImage(file);
    const maxSide = 1600;
    const scale = Math.min(1, maxSide / Math.max(image.naturalWidth, image.naturalHeight));
    const width = Math.max(1, Math.round(image.naturalWidth * scale));
    const height = Math.max(1, Math.round(image.naturalHeight * scale));
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    canvas.getContext('2d', { alpha: false }).drawImage(image, 0, 0, width, height);
    const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/webp', .84));
    if (!blob) return file;
    return new File([blob], `${file.name.replace(/\.[^.]+$/, '') || 'cake'}.webp`, { type: 'image/webp' });
  }

  $('#product-image')?.addEventListener('change', event => {
    const file = event.target.files?.[0];
    if (!file) return setImagePreview(state.editingProduct?.imageUrl || '');
    const url = URL.createObjectURL(file);
    setImagePreview(url);
    setTimeout(() => URL.revokeObjectURL(url), 5000);
  });

  productForm?.addEventListener('submit', async event => {
    event.preventDefault();
    if (!productForm.reportValidity()) return;
    const alert = $('#product-alert');
    const button = productForm.querySelector('button[type="submit"]');
    alert.textContent = '';
    button.disabled = true;
    button.textContent = 'ছবি প্রস্তুত হচ্ছে…';
    try {
      const formData = new FormData(productForm);
      const originalFile = productForm.elements.image.files?.[0];
      if (originalFile) {
        const compressed = await compressImage(originalFile);
        if (compressed.size > 4 * 1024 * 1024) throw new Error('ছবিটি ৪ MB-এর কম করুন।');
        formData.set('image', compressed, compressed.name);
      } else {
        formData.delete('image');
      }
      button.textContent = 'Save হচ্ছে…';
      const editing = state.editingProduct;
      await api(editing ? `/api/admin/products/${encodeURIComponent(editing.id)}` : '/api/admin/products', {
        method: editing ? 'PUT' : 'POST',
        body: formData
      });
      closeProductDialog();
      showToast(editing ? 'কেকের তথ্য update হয়েছে।' : 'নতুন কেক যোগ হয়েছে।');
      await loadProducts();
    } catch (error) {
      alert.textContent = error.message;
    } finally {
      button.disabled = false;
      button.textContent = 'কেক save করুন';
    }
  });

  async function deleteProduct(product) {
    const confirmed = window.confirm(`“${product.name}” মুছে ফেলবেন? এই কাজ ফেরত আনা যাবে না।`);
    if (!confirmed) return;
    try {
      await api(`/api/admin/products/${encodeURIComponent(product.id)}`, { method: 'DELETE' });
      showToast('কেক মুছে ফেলা হয়েছে।');
      await loadProducts();
    } catch (error) {
      showToast(error.message, 'error');
    }
  }

  function renderOrderFilters() {
    const wrapper = $('#order-filters');
    wrapper.replaceChildren();
    ['all', ...state.statuses].forEach(status => {
      const count = status === 'all' ? state.orders.length : state.orders.filter(order => order.status === status).length;
      const button = document.createElement('button');
      button.type = 'button';
      button.className = `order-filter${state.orderFilter === status ? ' active' : ''}`;
      button.textContent = `${status === 'all' ? 'সব' : status} (${count})`;
      button.addEventListener('click', () => {
        state.orderFilter = status;
        renderOrderFilters();
        renderOrders();
      });
      wrapper.append(button);
    });
  }

  function detailBlock(label, value) {
    const block = document.createElement('div');
    const span = document.createElement('span');
    span.textContent = label;
    const strong = document.createElement('strong');
    strong.textContent = value || '—';
    block.append(span, strong);
    return block;
  }

  function renderOrders() {
    renderOrderFilters();
    const list = $('#order-list');
    list.replaceChildren();
    const orders = state.orderFilter === 'all' ? state.orders : state.orders.filter(order => order.status === state.orderFilter);
    if (!orders.length) {
      const empty = document.createElement('div');
      empty.className = 'empty-card';
      empty.textContent = 'এই status-এ কোনো অর্ডার নেই।';
      list.append(empty);
      return;
    }

    orders.forEach(order => {
      const card = document.createElement('article');
      card.className = 'order-card';
      const head = document.createElement('div');
      head.className = 'order-card-head';
      const titleBlock = document.createElement('div');
      const id = document.createElement('span');
      id.className = 'order-id';
      id.textContent = order.id;
      const title = document.createElement('h3');
      title.textContent = order.cakeName;
      const date = document.createElement('span');
      date.className = 'order-date';
      date.textContent = `Received: ${formatDate(order.createdAt)}`;
      titleBlock.append(id, title, date);

      const select = document.createElement('select');
      select.className = 'status-select';
      state.statuses.forEach(status => select.add(new Option(status, status, false, status === order.status)));
      select.addEventListener('change', async () => {
        select.disabled = true;
        try {
          await api(`/api/admin/orders/${encodeURIComponent(order.id)}`, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ status: select.value })
          });
          order.status = select.value;
          showToast('Order status update হয়েছে।');
          renderOrderFilters();
        } catch (error) {
          select.value = order.status;
          showToast(error.message, 'error');
        } finally {
          select.disabled = false;
        }
      });
      head.append(titleBlock, select);

      const details = document.createElement('div');
      details.className = 'order-details';
      details.append(
        detailBlock('Customer', order.customerName),
        detailBlock('Phone', order.phone),
        detailBlock('Event date', order.eventDate),
        detailBlock('Size', order.size),
        detailBlock('Location', order.location),
        detailBlock('Status', order.status)
      );
      card.append(head, details);
      if (order.notes) {
        const notes = document.createElement('p');
        notes.className = 'order-notes';
        notes.textContent = order.notes;
        card.append(notes);
      }
      const actions = document.createElement('div');
      actions.className = 'order-actions';
      actions.append(makeButton('অর্ডার মুছুন', 'danger-button', async () => {
        if (!window.confirm(`${order.id} মুছে ফেলবেন?`)) return;
        try {
          await api(`/api/admin/orders/${encodeURIComponent(order.id)}`, { method: 'DELETE' });
          state.orders = state.orders.filter(item => item.id !== order.id);
          renderOrders();
          showToast('অর্ডার মুছে ফেলা হয়েছে।');
        } catch (error) { showToast(error.message, 'error'); }
      }));
      card.append(actions);
      list.append(card);
    });
  }

  async function loadOrders() {
    const list = $('#order-list');
    list.innerHTML = '<div class="admin-skeleton wide"></div>';
    try {
      const data = await api('/api/admin/orders');
      state.orders = data.orders || [];
      state.statuses = data.statuses || [];
      renderOrders();
    } catch (error) {
      list.replaceChildren();
      const empty = document.createElement('div');
      empty.className = 'empty-card';
      empty.textContent = error.message;
      list.append(empty);
    }
  }
  $('#refresh-orders')?.addEventListener('click', loadOrders);

  async function loadSettings() {
    const form = $('#settings-form');
    try {
      const { settings } = await api('/api/admin/settings');
      Object.entries(settings || {}).forEach(([key, value]) => {
        if (form.elements[key]) form.elements[key].value = value ?? '';
      });
    } catch (error) {
      $('#settings-alert').textContent = error.message;
    }
  }

  $('#settings-form')?.addEventListener('submit', async event => {
    event.preventDefault();
    const form = event.currentTarget;
    const alert = $('#settings-alert');
    const button = form.querySelector('button[type="submit"]');
    alert.textContent = '';
    alert.classList.remove('success');
    button.disabled = true;
    button.textContent = 'Save হচ্ছে…';
    try {
      const data = Object.fromEntries(new FormData(form));
      await api('/api/admin/settings', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(data)
      });
      alert.textContent = 'Settings save হয়েছে। Website refresh করলে পরিবর্তন দেখাবে।';
      alert.classList.add('success');
      showToast('Website settings update হয়েছে।');
    } catch (error) {
      alert.textContent = error.message;
    } finally {
      button.disabled = false;
      button.textContent = 'Settings save করুন';
    }
  });

  $('#password-form')?.addEventListener('submit', async event => {
    event.preventDefault();
    const form = event.currentTarget;
    const alert = $('#password-alert');
    const button = form.querySelector('button[type="submit"]');
    const data = Object.fromEntries(new FormData(form));
    alert.textContent = '';
    alert.classList.remove('success');
    if (data.newPassword !== data.confirmPassword) {
      alert.textContent = 'নতুন password দুইবার একইভাবে লিখুন।';
      return;
    }
    button.disabled = true;
    button.textContent = 'Password বদলাচ্ছে…';
    try {
      await api('/api/admin/change-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ currentPassword: data.currentPassword, newPassword: data.newPassword })
      });
      form.reset();
      alert.textContent = 'Password পরিবর্তন হয়েছে।';
      alert.classList.add('success');
      showToast('Password পরিবর্তন হয়েছে।');
    } catch (error) {
      alert.textContent = error.message;
    } finally {
      button.disabled = false;
      button.textContent = 'Password বদলান';
    }
  });

  checkSession();
})();
