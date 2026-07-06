import crypto from 'node:crypto';
import sharp from 'sharp';
import { getStore } from '@netlify/blobs';
import { seedProducts, seedSettings } from '../lib/seed.mjs';

const COOKIE_NAME = 'sbh_admin';
const SESSION_SECONDS = 60 * 60 * 24 * 7;
const MAX_IMAGE_BYTES = 4 * 1024 * 1024;
const PRODUCT_CATEGORIES = [
  'Birthday Cake',
  'Celebration Cake',
  'Theme Cake',
  'Kids Cake',
  'Floral Cake',
  'Premium Cake',
  'Dessert Tub',
  'Other'
];
const ORDER_STATUSES = ['New', 'Confirmed', 'Baking', 'Ready', 'Completed', 'Cancelled'];

class HttpError extends Error {
  constructor(status, message, details = null) {
    super(message);
    this.status = status;
    this.details = details;
  }
}

const dataStore = () => getStore({ name: 'sbh-data', consistency: 'strong' });
const imageStore = () => getStore({ name: 'sbh-images', consistency: 'strong' });
const orderStore = () => getStore({ name: 'sbh-orders', consistency: 'strong' });

const securityHeaders = {
  'Content-Security-Policy': "default-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; script-src 'self'; connect-src 'self'; frame-src https://www.google.com https://maps.google.com; form-action 'self'; base-uri 'self'; frame-ancestors 'self'",
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'strict-origin-when-cross-origin'
};

function json(data, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      ...securityHeaders,
      ...extraHeaders
    }
  });
}

function cleanText(value, maxLength, fieldName, required = true) {
  const text = String(value ?? '').replace(/\s+/g, ' ').trim();
  if (required && !text) throw new HttpError(400, `${fieldName} দিতে হবে।`);
  if (text.length > maxLength) throw new HttpError(400, `${fieldName} অনেক বড়।`);
  return text;
}

function parseBoolean(value, defaultValue = false) {
  if (value === undefined || value === null || value === '') return defaultValue;
  return ['1', 'true', 'yes', 'on'].includes(String(value).toLowerCase());
}

function parsePrice(value) {
  const price = Number(value);
  if (!Number.isFinite(price) || price < 0 || price > 1000000) {
    throw new HttpError(400, 'সঠিক দাম লিখুন।');
  }
  return Math.round(price);
}

function parseCookies(request) {
  const header = request.headers.get('cookie') || '';
  return Object.fromEntries(
    header
      .split(';')
      .map(item => item.trim())
      .filter(Boolean)
      .map(item => {
        const index = item.indexOf('=');
        return index === -1
          ? [decodeURIComponent(item), '']
          : [decodeURIComponent(item.slice(0, index)), decodeURIComponent(item.slice(index + 1))];
      })
  );
}

function base64url(input) {
  return Buffer.from(input).toString('base64url');
}

function safeEqual(a, b) {
  const left = Buffer.from(String(a));
  const right = Buffer.from(String(b));
  return left.length === right.length && crypto.timingSafeEqual(left, right);
}

function hashPassword(password, salt = crypto.randomBytes(16).toString('hex')) {
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return { salt, hash };
}

function verifyPassword(password, record) {
  if (!record?.salt || !record?.passwordHash) return false;
  const calculated = crypto.scryptSync(password, record.salt, 64).toString('hex');
  return safeEqual(calculated, record.passwordHash);
}

function signToken(username, secret) {
  const payload = base64url(JSON.stringify({ username, exp: Math.floor(Date.now() / 1000) + SESSION_SECONDS }));
  const signature = crypto.createHmac('sha256', secret).update(payload).digest('base64url');
  return `${payload}.${signature}`;
}

function verifyToken(token, authRecord) {
  if (!token || !authRecord?.sessionSecret) return false;
  const [payload, signature] = token.split('.');
  if (!payload || !signature) return false;
  const expected = crypto.createHmac('sha256', authRecord.sessionSecret).update(payload).digest('base64url');
  if (!safeEqual(signature, expected)) return false;
  try {
    const decoded = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    return decoded.username === authRecord.username && Number(decoded.exp) > Math.floor(Date.now() / 1000);
  } catch {
    return false;
  }
}

function authCookie(request, token) {
  const secure = new URL(request.url).protocol === 'https:' ? '; Secure' : '';
  return `${COOKIE_NAME}=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${SESSION_SECONDS}${secure}`;
}

function clearAuthCookie(request) {
  const secure = new URL(request.url).protocol === 'https:' ? '; Secure' : '';
  return `${COOKIE_NAME}=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0${secure}`;
}

function assertSameOrigin(request) {
  const origin = request.headers.get('origin');
  if (!origin) return;
  const current = new URL(request.url).origin;
  if (origin !== current) throw new HttpError(403, 'অননুমোদিত request।');
}

async function getDocument(key, fallback) {
  const store = dataStore();
  let entry = await store.getWithMetadata(key, { type: 'json' });
  if (entry !== null) return entry;

  const created = await store.setJSON(key, fallback, { onlyIfNew: true });
  if (created.modified) return { data: structuredClone(fallback), etag: created.etag };

  entry = await store.getWithMetadata(key, { type: 'json' });
  if (entry === null) throw new HttpError(500, 'ডাটা চালু করা যায়নি।');
  return entry;
}

async function mutateDocument(key, fallback, mutate) {
  const store = dataStore();
  for (let attempt = 0; attempt < 4; attempt += 1) {
    const entry = await getDocument(key, fallback);
    const next = await mutate(structuredClone(entry.data));
    const result = await store.setJSON(key, next, { onlyIfMatch: entry.etag });
    if (result.modified) return next;
  }
  throw new HttpError(409, 'একই সময়ে আরেকটি পরিবর্তন হয়েছে। আবার চেষ্টা করুন।');
}

async function getProducts() {
  const entry = await getDocument('catalog', seedProducts);
  return Array.isArray(entry.data) ? entry.data : structuredClone(seedProducts);
}

async function getSettings() {
  const entry = await getDocument('settings', seedSettings);
  return { ...seedSettings, ...(entry.data || {}) };
}

async function getAdminRecord() {
  return dataStore().get('admin-auth', { type: 'json' });
}

async function initializeAdmin(username, password) {
  const expectedUsername = process.env.ADMIN_USERNAME;
  const expectedPassword = process.env.ADMIN_PASSWORD;

  if (!expectedUsername || !expectedPassword) {
    throw new HttpError(503, 'Netlify Environment Variables-এ ADMIN_USERNAME ও ADMIN_PASSWORD সেট করা হয়নি।');
  }
  if (!safeEqual(username, expectedUsername) || !safeEqual(password, expectedPassword)) {
    return null;
  }

  const { salt, hash } = hashPassword(password);
  const record = {
    username,
    salt,
    passwordHash: hash,
    sessionSecret: crypto.randomBytes(32).toString('hex'),
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString()
  };
  const result = await dataStore().setJSON('admin-auth', record, { onlyIfNew: true });
  return result.modified ? record : getAdminRecord();
}

async function authenticate(request) {
  const authRecord = await getAdminRecord();
  const token = parseCookies(request)[COOKIE_NAME];
  if (!authRecord || !verifyToken(token, authRecord)) throw new HttpError(401, 'আবার login করুন।');
  return authRecord;
}

async function processImage(file) {
  if (!file || typeof file.arrayBuffer !== 'function' || file.size === 0) {
    throw new HttpError(400, 'একটি কেকের ছবি দিন।');
  }
  if (file.size > MAX_IMAGE_BYTES) {
    throw new HttpError(413, 'ছবির সাইজ ৪ MB-এর কম রাখুন।');
  }
  const allowed = new Set(['image/jpeg', 'image/png', 'image/webp']);
  if (!allowed.has(file.type)) throw new HttpError(400, 'শুধু JPG, PNG বা WebP ছবি ব্যবহার করুন।');

  const input = Buffer.from(await file.arrayBuffer());
  let output;
  try {
    output = await sharp(input, { failOn: 'warning', limitInputPixels: 40_000_000 })
      .rotate()
      .resize({ width: 1600, height: 1600, fit: 'inside', withoutEnlargement: true })
      .webp({ quality: 84, effort: 4 })
      .toBuffer();
  } catch {
    throw new HttpError(400, 'ছবিটি পড়া যায়নি। অন্য ছবি চেষ্টা করুন।');
  }

  const key = `${crypto.randomUUID()}.webp`;
  await imageStore().set(key, new Blob([output], { type: 'image/webp' }), {
    metadata: {
      contentType: 'image/webp',
      originalName: cleanText(file.name || 'cake-image', 160, 'ফাইলের নাম', false),
      uploadedAt: new Date().toISOString(),
      bytes: output.length
    }
  });
  return { key, url: `/api/media/${key}` };
}

function productFromForm(form, existing = null) {
  const now = new Date().toISOString();
  const category = cleanText(form.get('category'), 60, 'Category');
  return {
    ...(existing || {}),
    id: existing?.id || crypto.randomUUID(),
    name: cleanText(form.get('name'), 100, 'কেকের নাম'),
    category: PRODUCT_CATEGORIES.includes(category) ? category : category,
    price: parsePrice(form.get('price')),
    description: cleanText(form.get('description'), 600, 'Description', false),
    featured: parseBoolean(form.get('featured')),
    active: parseBoolean(form.get('active'), true),
    sortOrder: Number.isFinite(Number(form.get('sortOrder'))) ? Number(form.get('sortOrder')) : (existing?.sortOrder || Date.now()),
    createdAt: existing?.createdAt || now,
    updatedAt: now
  };
}

function publicProduct(product) {
  return {
    id: product.id,
    name: product.name,
    category: product.category,
    price: product.price,
    description: product.description,
    imageUrl: product.imageUrl,
    featured: Boolean(product.featured)
  };
}

function normalizeWhatsapp(value) {
  return String(value || '').replace(/\D/g, '');
}

function validateMapUrl(value) {
  const text = cleanText(value, 1600, 'Google Map URL', false);
  if (!text) return '';
  let parsed;
  try {
    parsed = new URL(text);
  } catch {
    throw new HttpError(400, 'সঠিক Google Maps embed URL দিন।');
  }
  const allowedHost = parsed.hostname === 'www.google.com' || parsed.hostname === 'maps.google.com';
  if (!allowedHost || !parsed.pathname.startsWith('/maps/embed')) {
    throw new HttpError(400, 'শুধু Google Maps embed URL ব্যবহার করা যাবে।');
  }
  return parsed.toString();
}

function pathFromRequest(request) {
  let pathname = new URL(request.url).pathname;
  pathname = pathname.replace(/^\/\.netlify\/functions\/api/, '');
  pathname = pathname.replace(/^\/api/, '');
  return pathname || '/';
}

async function route(request) {
  const method = request.method.toUpperCase();
  const path = pathFromRequest(request);

  if (method === 'GET' && path === '/public') {
    const [products, settings] = await Promise.all([getProducts(), getSettings()]);
    const visible = products
      .filter(product => product.active)
      .sort((a, b) => Number(b.featured) - Number(a.featured) || Number(a.sortOrder) - Number(b.sortOrder))
      .map(publicProduct);
    return json({ products: visible, settings });
  }

  if (method === 'GET' && path.startsWith('/media/')) {
    const key = decodeURIComponent(path.slice('/media/'.length));
    if (!/^[a-f0-9-]{36}\.webp$/i.test(key)) throw new HttpError(404, 'ছবি পাওয়া যায়নি।');
    const entry = await imageStore().getWithMetadata(key, { type: 'arrayBuffer' });
    if (entry === null) throw new HttpError(404, 'ছবি পাওয়া যায়নি।');
    return new Response(entry.data, {
      status: 200,
      headers: {
        'Content-Type': entry.metadata?.contentType || 'image/webp',
        'Cache-Control': 'public, max-age=31536000, immutable',
        ETag: entry.etag,
        ...securityHeaders
      }
    });
  }

  if (method === 'POST' && path === '/orders') {
    assertSameOrigin(request);
    const body = await request.json();
    const settings = await getSettings();
    const products = await getProducts();
    const selected = products.find(item => item.id === body.cakeId && item.active);
    const cakeName = selected?.name || cleanText(body.cakeName || 'Custom Cake', 100, 'কেকের নাম');
    const order = {
      id: `SBH-${Date.now().toString(36).toUpperCase()}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`,
      customerName: cleanText(body.customerName, 80, 'নাম'),
      phone: cleanText(body.phone, 30, 'ফোন নম্বর'),
      cakeId: selected?.id || '',
      cakeName,
      eventDate: cleanText(body.eventDate, 20, 'তারিখ'),
      size: cleanText(body.size, 40, 'সাইজ', false),
      location: cleanText(body.location, 180, 'ডেলিভারি বা পিকআপ স্থান'),
      notes: cleanText(body.notes, 800, 'বিশেষ নির্দেশনা', false),
      status: 'New',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    };
    await orderStore().setJSON(`order-${order.id}`, order, { onlyIfNew: true });

    const message = [
      "আসসালামু আলাইকুম, Samia's Baking House-এ অর্ডার করতে চাই।",
      `Order ID: ${order.id}`,
      `নাম: ${order.customerName}`,
      `ফোন: ${order.phone}`,
      `কেক: ${order.cakeName}`,
      order.size ? `সাইজ/ওজন: ${order.size}` : '',
      `তারিখ: ${order.eventDate}`,
      `স্থান: ${order.location}`,
      order.notes ? `নোট: ${order.notes}` : ''
    ].filter(Boolean).join('\n');
    const whatsapp = normalizeWhatsapp(settings.whatsapp);
    return json({
      ok: true,
      orderId: order.id,
      whatsappUrl: whatsapp ? `https://wa.me/${whatsapp}?text=${encodeURIComponent(message)}` : ''
    }, 201);
  }

  if (method === 'POST' && path === '/auth/login') {
    assertSameOrigin(request);
    const body = await request.json();
    const username = cleanText(body.username, 80, 'Username');
    const password = String(body.password || '');
    if (!password || password.length > 200) throw new HttpError(400, 'Password দিন।');

    let authRecord = await getAdminRecord();
    if (!authRecord) authRecord = await initializeAdmin(username, password);
    if (!authRecord || authRecord.username !== username || !verifyPassword(password, authRecord)) {
      await new Promise(resolve => setTimeout(resolve, 350));
      throw new HttpError(401, 'Username বা password ভুল।');
    }
    const token = signToken(authRecord.username, authRecord.sessionSecret);
    return json({ ok: true, username: authRecord.username }, 200, { 'Set-Cookie': authCookie(request, token) });
  }

  if (method === 'POST' && path === '/auth/logout') {
    assertSameOrigin(request);
    return json({ ok: true }, 200, { 'Set-Cookie': clearAuthCookie(request) });
  }

  if (method === 'GET' && path === '/auth/session') {
    const authRecord = await authenticate(request);
    return json({ authenticated: true, username: authRecord.username });
  }

  if (path.startsWith('/admin/')) {
    if (method !== 'GET') assertSameOrigin(request);
    const authRecord = await authenticate(request);

    if (method === 'GET' && path === '/admin/products') {
      const products = await getProducts();
      products.sort((a, b) => Number(a.sortOrder) - Number(b.sortOrder));
      return json({ products, categories: PRODUCT_CATEGORIES });
    }

    if (method === 'POST' && path === '/admin/products') {
      const form = await request.formData();
      const image = await processImage(form.get('image'));
      const product = { ...productFromForm(form), imageKey: image.key, imageUrl: image.url };
      try {
        await mutateDocument('catalog', seedProducts, catalog => {
          catalog.push(product);
          return catalog;
        });
      } catch (error) {
        await imageStore().delete(image.key);
        throw error;
      }
      return json({ ok: true, product }, 201);
    }

    const productMatch = path.match(/^\/admin\/products\/([^/]+)$/);
    if (productMatch && method === 'PUT') {
      const productId = decodeURIComponent(productMatch[1]);
      const form = await request.formData();
      const currentProducts = await getProducts();
      const existing = currentProducts.find(item => item.id === productId);
      if (!existing) throw new HttpError(404, 'কেক পাওয়া যায়নি।');

      let newImage = null;
      const file = form.get('image');
      if (file && typeof file.arrayBuffer === 'function' && file.size > 0) newImage = await processImage(file);
      const updated = {
        ...productFromForm(form, existing),
        imageKey: newImage?.key ?? existing.imageKey,
        imageUrl: newImage?.url ?? existing.imageUrl
      };
      try {
        await mutateDocument('catalog', seedProducts, catalog =>
          catalog.map(item => item.id === productId ? updated : item)
        );
      } catch (error) {
        if (newImage?.key) await imageStore().delete(newImage.key);
        throw error;
      }
      if (newImage?.key && existing.imageKey) await imageStore().delete(existing.imageKey);
      return json({ ok: true, product: updated });
    }

    if (productMatch && method === 'DELETE') {
      const productId = decodeURIComponent(productMatch[1]);
      let removed = null;
      await mutateDocument('catalog', seedProducts, catalog => {
        removed = catalog.find(item => item.id === productId) || null;
        if (!removed) throw new HttpError(404, 'কেক পাওয়া যায়নি।');
        return catalog.filter(item => item.id !== productId);
      });
      if (removed?.imageKey) await imageStore().delete(removed.imageKey);
      return json({ ok: true });
    }

    if (method === 'GET' && path === '/admin/orders') {
      const { blobs } = await orderStore().list({ prefix: 'order-' });
      const orders = (await Promise.all(blobs.map(item => orderStore().get(item.key, { type: 'json' }))))
        .filter(Boolean)
        .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
      return json({ orders, statuses: ORDER_STATUSES });
    }

    const orderMatch = path.match(/^\/admin\/orders\/([^/]+)$/);
    if (orderMatch && method === 'PATCH') {
      const orderId = decodeURIComponent(orderMatch[1]);
      const key = `order-${orderId}`;
      const existing = await orderStore().get(key, { type: 'json' });
      if (!existing) throw new HttpError(404, 'Order পাওয়া যায়নি।');
      const body = await request.json();
      if (!ORDER_STATUSES.includes(body.status)) throw new HttpError(400, 'সঠিক status দিন।');
      const updated = { ...existing, status: body.status, updatedAt: new Date().toISOString() };
      await orderStore().setJSON(key, updated);
      return json({ ok: true, order: updated });
    }

    if (orderMatch && method === 'DELETE') {
      const orderId = decodeURIComponent(orderMatch[1]);
      await orderStore().delete(`order-${orderId}`);
      return json({ ok: true });
    }

    if (method === 'GET' && path === '/admin/settings') {
      return json({ settings: await getSettings() });
    }

    if (method === 'PUT' && path === '/admin/settings') {
      const body = await request.json();
      const next = {
        businessName: cleanText(body.businessName, 100, 'Business name'),
        phone: cleanText(body.phone, 30, 'Phone'),
        whatsapp: normalizeWhatsapp(cleanText(body.whatsapp, 30, 'WhatsApp')),
        email: cleanText(body.email, 120, 'Email'),
        address: cleanText(body.address, 180, 'ঠিকানা'),
        heroTitle: cleanText(body.heroTitle, 180, 'Hero title'),
        heroSubtitle: cleanText(body.heroSubtitle, 300, 'Hero subtitle'),
        notice: cleanText(body.notice, 400, 'Notice', false),
        serviceArea: cleanText(body.serviceArea, 400, 'Service area'),
        mapEmbedUrl: validateMapUrl(body.mapEmbedUrl)
      };
      await mutateDocument('settings', seedSettings, () => next);
      return json({ ok: true, settings: next });
    }

    if (method === 'POST' && path === '/admin/change-password') {
      const body = await request.json();
      const currentPassword = String(body.currentPassword || '');
      const newPassword = String(body.newPassword || '');
      if (!verifyPassword(currentPassword, authRecord)) throw new HttpError(400, 'বর্তমান password ভুল।');
      if (newPassword.length < 10 || newPassword.length > 200) {
        throw new HttpError(400, 'নতুন password অন্তত ১০ অক্ষরের দিন।');
      }
      const { salt, hash } = hashPassword(newPassword);
      const updated = {
        ...authRecord,
        salt,
        passwordHash: hash,
        sessionSecret: crypto.randomBytes(32).toString('hex'),
        updatedAt: new Date().toISOString()
      };
      await dataStore().setJSON('admin-auth', updated);
      const token = signToken(updated.username, updated.sessionSecret);
      return json({ ok: true }, 200, { 'Set-Cookie': authCookie(request, token) });
    }
  }

  throw new HttpError(404, 'পৃষ্ঠা পাওয়া যায়নি।');
}

export default async function handler(request) {
  try {
    return await route(request);
  } catch (error) {
    if (error instanceof SyntaxError) return json({ error: 'Request-এর তথ্য সঠিক নয়।' }, 400);
    if (error instanceof HttpError) {
      return json({ error: error.message, details: error.details }, error.status);
    }
    console.error('Unhandled API error:', error);
    return json({ error: 'Server-এ সমস্যা হয়েছে। কিছুক্ষণ পর আবার চেষ্টা করুন।' }, 500);
  }
}
