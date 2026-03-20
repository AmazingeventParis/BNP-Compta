require('dotenv').config();
const express = require('express');
const cors = require('cors');
const cron = require('node-cron');
const { createClient } = require('@supabase/supabase-js');
const BridgeClient = require('./bridge');
const { categorize, getCategoryColor, RULES } = require('./categories');

const app = express();
app.use(cors());
app.use(express.json());
app.use(express.static('public'));

const PORT = process.env.PORT || 3000;
const APP_URL = process.env.APP_URL || `http://localhost:${PORT}`;

const supabase = createClient(
  process.env.SUPABASE_URL,
  process.env.SUPABASE_SERVICE_KEY
);

const bridge = new BridgeClient(
  process.env.BRIDGE_CLIENT_ID,
  process.env.BRIDGE_CLIENT_SECRET
);

// --- Init tables via raw SQL ---

async function initTables() {
  const { Client } = require('pg');
  const pgClient = new Client({
    host: process.env.PG_HOST || 'supabase-db',
    port: parseInt(process.env.PG_PORT || '5432'),
    user: process.env.PG_USER || 'postgres',
    password: process.env.PG_PASSWORD || process.env.SUPABASE_DB_PASSWORD,
    database: process.env.PG_DATABASE || 'postgres',
    ssl: false
  });

  try {
    await pgClient.connect();
    await pgClient.query(`
      CREATE TABLE IF NOT EXISTS compta_bridge_config (
        id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
        bridge_user_uuid TEXT,
        access_token TEXT,
        token_expires_at TIMESTAMPTZ,
        item_id TEXT,
        last_sync TIMESTAMPTZ,
        created_at TIMESTAMPTZ DEFAULT NOW(),
        updated_at TIMESTAMPTZ DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS compta_accounts (
        id SERIAL PRIMARY KEY,
        bridge_account_id BIGINT UNIQUE NOT NULL,
        name TEXT,
        iban TEXT,
        balance NUMERIC(12,2),
        currency TEXT DEFAULT 'EUR',
        item_id BIGINT,
        updated_at TIMESTAMPTZ DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS compta_transactions (
        id SERIAL PRIMARY KEY,
        bridge_transaction_id BIGINT UNIQUE NOT NULL,
        account_id BIGINT,
        date DATE NOT NULL,
        description TEXT,
        clean_description TEXT,
        amount NUMERIC(12,2) NOT NULL,
        currency TEXT DEFAULT 'EUR',
        category TEXT,
        bridge_category_id INT,
        is_future BOOLEAN DEFAULT FALSE,
        created_at TIMESTAMPTZ DEFAULT NOW()
      );

      CREATE INDEX IF NOT EXISTS idx_compta_tx_date ON compta_transactions(date DESC);
      CREATE INDEX IF NOT EXISTS idx_compta_tx_category ON compta_transactions(category);
      CREATE INDEX IF NOT EXISTS idx_compta_tx_account ON compta_transactions(account_id);
    `);
    console.log('[INIT] Tables creees/verifiees');
    await pgClient.end();
  } catch (err) {
    console.error('[INIT] Erreur creation tables:', err.message);
    try { await pgClient.end(); } catch(e) {}
  }
}

// --- Helpers ---

async function getConfig() {
  const { data } = await supabase
    .from('compta_bridge_config')
    .select('*')
    .limit(1)
    .single();
  return data;
}

async function saveConfig(config) {
  const existing = await getConfig();
  if (existing) {
    await supabase
      .from('compta_bridge_config')
      .update({ ...config, updated_at: new Date().toISOString() })
      .eq('id', existing.id);
  } else {
    await supabase
      .from('compta_bridge_config')
      .insert(config);
  }
}

async function getValidToken() {
  const config = await getConfig();
  if (!config?.bridge_user_uuid) return null;

  if (config.access_token && config.token_expires_at) {
    const expires = new Date(config.token_expires_at);
    if (expires > new Date(Date.now() + 60000)) {
      return config.access_token;
    }
  }

  const tokenData = await bridge.createAuthToken(config.bridge_user_uuid);
  await saveConfig({
    access_token: tokenData.access_token,
    token_expires_at: tokenData.expires_at
  });
  return tokenData.access_token;
}

// --- Sync Logic ---

async function syncTransactions() {
  console.log('[SYNC] Demarrage sync...');
  const token = await getValidToken();
  if (!token) {
    console.log('[SYNC] Pas de token, connexion bancaire requise');
    return { error: 'Connexion bancaire requise' };
  }

  // Sync accounts
  const accounts = await bridge.listAccounts(token);
  for (const acc of accounts) {
    await supabase.from('compta_accounts').upsert({
      bridge_account_id: acc.id,
      name: acc.name,
      iban: acc.iban || null,
      balance: acc.balance,
      currency: acc.currency_code || 'EUR',
      item_id: acc.item_id,
      updated_at: new Date().toISOString()
    }, { onConflict: 'bridge_account_id' });
  }
  console.log(`[SYNC] ${accounts.length} comptes synchronises`);

  // Determine since date
  const { data: lastTx } = await supabase
    .from('compta_transactions')
    .select('date')
    .order('date', { ascending: false })
    .limit(1)
    .single();

  let sinceDate;
  if (lastTx?.date) {
    const d = new Date(lastTx.date);
    d.setDate(d.getDate() - 3);
    sinceDate = d.toISOString().split('T')[0] + 'T00:00:00.000Z';
  } else {
    const d = new Date();
    d.setMonth(d.getMonth() - 3);
    sinceDate = d.toISOString().split('T')[0] + 'T00:00:00.000Z';
  }

  // Fetch transactions
  const transactions = await bridge.fetchAllTransactionsSince(token, sinceDate);
  console.log(`[SYNC] ${transactions.length} transactions recuperees`);

  let inserted = 0;
  for (const tx of transactions) {
    const category = categorize(tx.clean_description || tx.description);
    const { error } = await supabase.from('compta_transactions').upsert({
      bridge_transaction_id: tx.id,
      account_id: tx.account_id,
      date: tx.date,
      description: tx.description,
      clean_description: tx.clean_description,
      amount: tx.amount,
      currency: tx.currency_code || 'EUR',
      category: category,
      bridge_category_id: tx.category_id,
      is_future: tx.is_future || false
    }, { onConflict: 'bridge_transaction_id' });

    if (!error) inserted++;
  }

  console.log(`[SYNC] ${inserted} transactions inserees/mises a jour`);
  await saveConfig({ last_sync: new Date().toISOString() });
  return { accounts: accounts.length, transactions: inserted };
}

// --- Routes ---

// Setup: create Bridge user + connect session
app.get('/api/setup', async (req, res) => {
  try {
    let config = await getConfig();

    // Create Bridge user if needed
    if (!config?.bridge_user_uuid) {
      const user = await bridge.createUser('BNP', 'Compta', 'bnp-compta-main');
      await saveConfig({ bridge_user_uuid: user.uuid });
      config = await getConfig();
    }

    // Get token
    const tokenData = await bridge.createAuthToken(config.bridge_user_uuid);
    await saveConfig({
      access_token: tokenData.access_token,
      token_expires_at: tokenData.expires_at
    });

    // Create connect session
    const session = await bridge.createConnectSession(tokenData.access_token, {
      country: 'fr'
    });

    res.json({ connect_url: session.url });
  } catch (err) {
    console.error('[SETUP]', err.response?.data || err.message);
    res.status(500).json({ error: err.response?.data || err.message });
  }
});

// Status
app.get('/api/status', async (req, res) => {
  try {
    const config = await getConfig();
    const token = config?.access_token ? await getValidToken() : null;
    let items = [];

    if (token) {
      try {
        const itemsData = await bridge.listItems(token);
        items = itemsData.resources || [];
      } catch (e) {}
    }

    res.json({
      connected: items.length > 0,
      bridge_user: !!config?.bridge_user_uuid,
      items_count: items.length,
      last_sync: config?.last_sync || null
    });
  } catch (err) {
    res.json({ connected: false, bridge_user: false, items_count: 0, last_sync: null });
  }
});

// Accounts
app.get('/api/accounts', async (req, res) => {
  const { data, error } = await supabase
    .from('compta_accounts')
    .select('*')
    .order('name');
  res.json(data || []);
});

// Transactions
app.get('/api/transactions', async (req, res) => {
  const { month, category, search, limit = 200, offset = 0 } = req.query;

  let query = supabase
    .from('compta_transactions')
    .select('*')
    .order('date', { ascending: false })
    .range(parseInt(offset), parseInt(offset) + parseInt(limit) - 1);

  if (month) {
    const start = `${month}-01`;
    const [y, m] = month.split('-').map(Number);
    const end = new Date(y, m, 0).toISOString().split('T')[0];
    query = query.gte('date', start).lte('date', end);
  }

  if (category && category !== 'Toutes') {
    query = query.eq('category', category);
  }

  if (search) {
    query = query.or(`description.ilike.%${search}%,clean_description.ilike.%${search}%`);
  }

  const { data, error } = await query;
  res.json(data || []);
});

// Summary
app.get('/api/summary', async (req, res) => {
  const { month } = req.query;

  let query = supabase.from('compta_transactions').select('amount, category, date');

  if (month) {
    const start = `${month}-01`;
    const [y, m] = month.split('-').map(Number);
    const end = new Date(y, m, 0).toISOString().split('T')[0];
    query = query.gte('date', start).lte('date', end);
  }

  const { data } = await query;
  const transactions = data || [];

  let totalIn = 0;
  let totalOut = 0;
  const byCategory = {};

  for (const tx of transactions) {
    if (tx.amount > 0) totalIn += tx.amount;
    else totalOut += Math.abs(tx.amount);

    if (!byCategory[tx.category]) {
      byCategory[tx.category] = { total: 0, count: 0 };
    }
    byCategory[tx.category].total += tx.amount;
    byCategory[tx.category].count++;
  }

  const categories = Object.entries(byCategory)
    .map(([name, data]) => ({
      name,
      total: Math.round(data.total * 100) / 100,
      count: data.count,
      color: getCategoryColor(name)
    }))
    .sort((a, b) => a.total - b.total);

  res.json({
    total_in: Math.round(totalIn * 100) / 100,
    total_out: Math.round(totalOut * 100) / 100,
    net: Math.round((totalIn - totalOut) * 100) / 100,
    count: transactions.length,
    categories
  });
});

// Categories list
app.get('/api/categories', (req, res) => {
  res.json(RULES.map(r => ({ name: r.category, color: r.color })));
});

// Manual sync
app.post('/api/sync', async (req, res) => {
  try {
    const result = await syncTransactions();
    res.json(result);
  } catch (err) {
    console.error('[SYNC ERROR]', err.response?.data || err.message);
    res.status(500).json({ error: err.response?.data || err.message });
  }
});

// Bridge webhook
app.post('/api/webhook/bridge', async (req, res) => {
  console.log('[WEBHOOK]', req.body);
  // Auto-sync when Bridge notifies us
  try {
    await syncTransactions();
  } catch (e) {
    console.error('[WEBHOOK SYNC]', e.message);
  }
  res.json({ ok: true });
});

// --- Cron: tous les jours a 6h ---
cron.schedule('0 6 * * *', async () => {
  console.log('[CRON] Sync quotidien...');
  try {
    await syncTransactions();
  } catch (err) {
    console.error('[CRON ERROR]', err.message);
  }
});

// --- Start ---
initTables().then(() => {
  app.listen(PORT, () => {
    console.log(`BNP Compta running on port ${PORT}`);
  });
});
