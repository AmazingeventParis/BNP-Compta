const axios = require('axios');

const BASE_URL = 'https://api.bridgeapi.io/v3/aggregation';
const BRIDGE_VERSION = '2025-01-15';

class BridgeClient {
  constructor(clientId, clientSecret) {
    this.clientId = clientId;
    this.clientSecret = clientSecret;
  }

  _headers(accessToken) {
    const h = {
      'Bridge-Version': BRIDGE_VERSION,
      'Client-Id': this.clientId,
      'Client-Secret': this.clientSecret,
      'Accept': 'application/json',
      'Content-Type': 'application/json'
    };
    if (accessToken) {
      h['Authorization'] = `Bearer ${accessToken}`;
    }
    return h;
  }

  async createUser(externalUserId) {
    const body = {};
    if (externalUserId) {
      body.external_user_id = externalUserId;
    }
    const res = await axios.post(`${BASE_URL}/users`, body, {
      headers: this._headers()
    });
    return res.data;
  }

  async listUsers() {
    const res = await axios.get(`${BASE_URL}/users`, {
      headers: this._headers()
    });
    return res.data.resources || res.data || [];
  }

  async createAuthToken(userUuid) {
    const res = await axios.post(`${BASE_URL}/authorization/token`, {
      user_uuid: userUuid
    }, { headers: this._headers() });
    return res.data;
  }

  async createConnectSession(accessToken, userEmail) {
    const res = await axios.post(`${BASE_URL}/connect-sessions`, {
      user_email: userEmail
    }, {
      headers: this._headers(accessToken)
    });
    return res.data;
  }

  async listItems(accessToken) {
    const res = await axios.get(`${BASE_URL}/items`, {
      headers: this._headers(accessToken)
    });
    return res.data;
  }

  async listAccounts(accessToken) {
    const all = [];
    let url = `${BASE_URL}/accounts`;
    while (url) {
      const res = await axios.get(url, {
        headers: this._headers(accessToken)
      });
      all.push(...(res.data.resources || []));
      url = res.data.pagination?.next_uri || null;
    }
    return all;
  }

  async listTransactions(accessToken, params = {}) {
    const query = new URLSearchParams();
    if (params.since) query.set('since', params.since);
    if (params.until) query.set('until', params.until);
    if (params.limit) query.set('limit', params.limit.toString());
    if (params.after) query.set('after', params.after);

    const url = `${BASE_URL}/transactions${query.toString() ? '?' + query.toString() : ''}`;
    const res = await axios.get(url, {
      headers: this._headers(accessToken)
    });
    return res.data;
  }

  async fetchAllTransactionsSince(accessToken, sinceDate) {
    const all = [];
    let params = { since: sinceDate, limit: 500 };

    while (true) {
      const data = await this.listTransactions(accessToken, params);
      all.push(...(data.resources || []));

      if (data.pagination?.next_uri) {
        const nextUrl = new URL(data.pagination.next_uri, BASE_URL);
        params = {
          since: nextUrl.searchParams.get('since') || sinceDate,
          limit: 500,
          after: nextUrl.searchParams.get('after')
        };
      } else {
        break;
      }
    }
    return all;
  }
}

module.exports = BridgeClient;
