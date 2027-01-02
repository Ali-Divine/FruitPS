import crypto from 'node:crypto';
import { createRoomManager } from '../src/net/roomEngine.js';

const WS_GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';

function encodeWsFrame(opcode, payloadBuf) {
  const len = payloadBuf.length;
  let header;
  if (len < 126) {
    header = Buffer.allocUnsafe(2);
    header[0] = 0x80 | opcode;
    header[1] = len;
  } else if (len < 65536) {
    header = Buffer.allocUnsafe(4);
    header[0] = 0x80 | opcode;
    header[1] = 126;
    header.writeUInt16BE(len, 2);
  } else {
    header = Buffer.allocUnsafe(10);
    header[0] = 0x80 | opcode;
    header[1] = 127;
    header.writeBigUInt64BE(BigInt(len), 2);
  }
  return Buffer.concat([header, payloadBuf]);
}

export function attachMultiplayerRelay(httpServer, { path = '/fruitps-ws' } = {}) {
  if (!httpServer || httpServer.__fruitpsRelayAttached) return null;
  httpServer.__fruitpsRelayAttached = true;

  const manager = createRoomManager();

  httpServer.on('upgrade', (req, socket) => {
    let url;
    try {
      url = new URL(req.url || '/', 'http://localhost');
    } catch {
      return;
    }
    if (!url.pathname.endsWith(path)) return;

    const key = req.headers['sec-websocket-key'];
    if (!key) {
      socket.write('HTTP/1.1 400 Bad Request\r\n\r\n');
      socket.destroy();
      return;
    }

    const accept = crypto.createHash('sha1').update(key + WS_GUID).digest('base64');
    socket.write(
      'HTTP/1.1 101 Switching Protocols\r\n' +
      'Upgrade: websocket\r\n' +
      'Connection: Upgrade\r\n' +
      `Sec-WebSocket-Accept: ${accept}\r\n` +
      '\r\n'
    );
    socket.setNoDelay(true);

    const client = manager.createClient((obj) => {
      if (client.closed || socket.destroyed || !socket.writable) return;
      try {
        socket.write(encodeWsFrame(0x1, Buffer.from(JSON.stringify(obj), 'utf8')));
      } catch {
        // Ignore transient write failures on half-closed sockets
      }
    });

    let recvBuf = Buffer.alloc(0);
    let fragOpcode = 0;
    let fragChunks = [];

    const cleanup = () => {
      if (client.closed) return;
      manager.removeClient(client);
    };

    socket.on('data', (chunk) => {
      recvBuf = Buffer.concat([recvBuf, chunk]);

      while (recvBuf.length >= 2) {
        const b0 = recvBuf[0];
        const b1 = recvBuf[1];
        const fin = (b0 & 0x80) !== 0;
        const opcode = b0 & 0x0f;
        const masked = (b1 & 0x80) !== 0;
        let payloadLen = b1 & 0x7f;
        let offset = 2;

        if (payloadLen === 126) {
          if (recvBuf.length < 4) return;
          payloadLen = recvBuf.readUInt16BE(2);
          offset = 4;
        } else if (payloadLen === 127) {
          if (recvBuf.length < 10) return;
          payloadLen = Number(recvBuf.readBigUInt64BE(2));
          offset = 10;
        }

        const totalLen = offset + (masked ? 4 : 0) + payloadLen;
        if (recvBuf.length < totalLen) return;

        const payload = Buffer.allocUnsafe(payloadLen);
        if (masked) {
          const mask = recvBuf.subarray(offset, offset + 4);
          const bodyStart = offset + 4;
          for (let i = 0; i < payloadLen; i++) {
            payload[i] = recvBuf[bodyStart + i] ^ mask[i & 3];
          }
        } else {
          recvBuf.copy(payload, 0, offset, offset + payloadLen);
        }

        recvBuf = recvBuf.subarray(totalLen);

        if (opcode === 0x8) {
          try {
            socket.write(encodeWsFrame(0x8, Buffer.alloc(0)));
          } catch {}
          socket.end();
          cleanup();
          return;
        }
        if (opcode === 0x9) {
          try {
            socket.write(encodeWsFrame(0xA, payload));
          } catch {}
          continue;
        }
        if (opcode === 0xA) continue;

        if (opcode === 0x0) {
          fragChunks.push(payload);
        } else {
          fragOpcode = opcode;
          fragChunks = [payload];
        }

        if (fin && fragOpcode === 0x1) {
          const text = Buffer.concat(fragChunks).toString('utf8');
          fragChunks = [];
          try {
            manager.handleMessage(client, JSON.parse(text));
          } catch {
            // Ignore malformed JSON packets
          }
        }
      }
    });

    socket.on('close', cleanup);
    socket.on('end', cleanup);
    socket.on('error', cleanup);
  });

  return { rooms: manager.rooms };
}
