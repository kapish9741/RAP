// Concurrent WebSocket connections (Socket.IO over engine.io v4), each holding open and answering pings.
// Uses guest tokens from freshly created requests (one per VU) to authenticate the handshake.
import http from 'k6/http';
import ws from 'k6/ws';
import { check } from 'k6';

import { BASE_URL, CUSTOMER_ORIGIN, sonipatPoint, uuid } from './lib/config.js';

export const options = {
  vus: Number(__ENV.SOCKETS || 100),
  duration: '2m',
  thresholds: { checks: ['rate>0.99'] },
};

export default function () {
  const body = {
    categoryCode: 'TYRE',
    vehicleType: 'BIKE',
    pickup: { ...sonipatPoint(), accuracyM: 15 },
  };
  const est = http.post(`${BASE_URL}/v1/pricing/estimate`, JSON.stringify(body), {
    headers: { 'content-type': 'application/json' },
  });
  const created = http.post(
    `${BASE_URL}/v1/service-requests`,
    JSON.stringify({
      ...body,
      contact: {
        name: 'Socket Load',
        phoneE164: `+9176${String(Math.floor(Math.random() * 1e8)).padStart(8, '0')}`,
      },
      consentVersion: 'load',
      acceptedTotalPaise: est.json('totalPaise'),
    }),
    {
      headers: {
        'content-type': 'application/json',
        origin: CUSTOMER_ORIGIN,
        'idempotency-key': uuid(),
      },
    },
  );
  const token = created.json('guestToken');
  const url = `${BASE_URL.replace(/^http/, 'ws')}/socket.io/?EIO=4&transport=websocket`;
  const res = ws.connect(url, { headers: { origin: CUSTOMER_ORIGIN } }, (socket) => {
    let connected = false;
    socket.on('message', (msg) => {
      if (msg.startsWith('0'))
        socket.send(`40${JSON.stringify({ guestToken: token })}`); // engine.io open → socket.io connect
      else if (msg.startsWith('40')) connected = true;
      else if (msg === '2') socket.send('3'); // ping → pong
    });
    socket.setTimeout(() => {
      check(connected, { 'socket.io connected': (c) => c === true });
      socket.close();
    }, 60_000);
  });
  check(res, { 'ws upgraded': (r) => r && r.status === 101 });
}
