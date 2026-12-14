// Tiny schema-driven protobuf wire decoder for Douyin live messages.
// Only the fields the UI needs are declared; unknown fields are skipped safely.

const SCHEMAS = {
  Response: {
    1: ['messages', 'message', 'Message', true],
    2: ['cursor', 'string'],
    4: ['now', 'int'],
    5: ['internal_ext', 'string'],
    8: ['heartbeat_duration', 'int'],
    9: ['need_ack', 'bool'],
  },
  Message: {
    1: ['method', 'string'],
    2: ['payload', 'bytes'],
    3: ['msg_id', 'int'],
  },
  Common: {
    1: ['method', 'string'],
    2: ['msg_id', 'int'],
    3: ['room_id', 'int'],
    4: ['create_time', 'int'],
    27: ['room_id_str', 'string'],
  },
  Image: {
    1: ['url_list', 'string', null, true],
  },
  User: {
    1: ['id', 'int'],
    3: ['nickname', 'string'],
    9: ['avatar_thumb', 'message', 'Image'],
  },
  Text: {
    1: ['key', 'string'],
    2: ['default_pattern', 'string'],
  },
  ChatMessage: {
    1: ['common', 'message', 'Common'],
    2: ['user', 'message', 'User'],
    3: ['content', 'string'],
  },
  EmojiChatMessage: {
    1: ['common', 'message', 'Common'],
    2: ['user', 'message', 'User'],
    4: ['emoji_content', 'message', 'Text'],
    5: ['default_content', 'string'],
  },
  GiftStruct: {
    1: ['image', 'message', 'Image'],
    12: ['diamond_count', 'int'],
    16: ['name', 'string'],
  },
  GiftMessage: {
    1: ['common', 'message', 'Common'],
    2: ['gift_id', 'int'],
    5: ['repeat_count', 'int'],
    7: ['user', 'message', 'User'],
    15: ['gift', 'message', 'GiftStruct'],
    29: ['total_count', 'int'],
  },
  MemberMessage: {
    1: ['common', 'message', 'Common'],
    2: ['user', 'message', 'User'],
    3: ['member_count', 'int'],
    10: ['action', 'int'],
    12: ['user_id', 'int'],
  },
  LikeMessage: {
    1: ['common', 'message', 'Common'],
    2: ['count', 'int'],
    3: ['total', 'int'],
    5: ['user', 'message', 'User'],
  },
  Contributor: {
    1: ['score', 'int'],
    2: ['user', 'message', 'User'],
    3: ['rank', 'int'],
  },
  RoomUserSeqMessage: {
    1: ['common', 'message', 'Common'],
    2: ['ranks', 'message', 'Contributor', true],
    3: ['total', 'int'],
    7: ['total_user', 'int'],
    8: ['total_user_str', 'string'],
  },
  RoomStatsMessage: {
    1: ['common', 'message', 'Common'],
    2: ['display_short', 'string'],
    3: ['display_middle', 'string'],
    5: ['display_value', 'int'],
  },
  ControlMessage: {
    1: ['common', 'message', 'Common'],
    2: ['action', 'int'],
    3: ['tips', 'string'],
  },
  RoomMessage: {
    1: ['common', 'message', 'Common'],
    2: ['content', 'string'],
  },
  SocialMessage: {
    1: ['common', 'message', 'Common'],
    2: ['user', 'message', 'User'],
    3: ['share_type', 'int'],
    4: ['action', 'int'],
    5: ['share_target', 'string'],
  },
};

const TE = new TextDecoder();

function readVarint(buf, pos) {
  let value = 0;
  let shift = 0;
  while (pos < buf.length && shift < 53) {
    const b = buf[pos++];
    value += (b & 0x7f) * 2 ** shift;
    if (!(b & 0x80)) return [value, pos];
    shift += 7;
  }
  return [value, pos];
}

function skip(buf, pos, wire) {
  if (wire === 0) return readVarint(buf, pos)[1];
  if (wire === 1) return pos + 8;
  if (wire === 2) {
    const [len, p] = readVarint(buf, pos);
    return p + len;
  }
  if (wire === 5) return pos + 4;
  return buf.length;
}

/** Decode one message. Returns null on malformed data instead of throwing. */
export function decode(buf, schemaName) {
  const schema = SCHEMAS[schemaName];
  if (!schema) return null;
  const out = {};
  let pos = 0;
  while (pos < buf.length) {
    let tag, p;
    try { [tag, p] = readVarint(buf, pos); } catch { break; }
    pos = p;
    const field = Math.floor(tag / 8);
    const wire = tag & 7;
    const def = schema[field];
    if (!def) { pos = skip(buf, pos, wire); continue; }

    const [name, type, sub, repeated] = def;
    let value;
    if (type === 'int' || type === 'bool') {
      if (wire !== 0) { pos = skip(buf, pos, wire); continue; }
      let v; [v, pos] = readVarint(buf, pos);
      value = type === 'bool' ? !!v : v;
    } else if (type === 'string' || type === 'bytes' || type === 'message') {
      if (wire !== 2) { pos = skip(buf, pos, wire); continue; }
      let len; [len, pos] = readVarint(buf, pos);
      const end = Math.min(pos + len, buf.length);
      const slice = buf.subarray(pos, end);
      pos = end;
      if (type === 'string') value = TE.decode(slice);
      else if (type === 'bytes') value = slice;
      else value = decode(slice, sub);
    } else {
      pos = skip(buf, pos, wire);
      continue;
    }

    if (repeated) {
      if (!out[name]) out[name] = [];
      out[name].push(value);
    } else {
      out[name] = value;
    }
  }
  return out;
}

const METHOD_MAP = {
  ChatMessage: 'ChatMessage',
  EmojiChatMessage: 'EmojiChatMessage',
  GiftMessage: 'GiftMessage',
  MemberMessage: 'MemberMessage',
  LikeMessage: 'LikeMessage',
  RoomUserSeqMessage: 'RoomUserSeqMessage',
  RoomStatsMessage: 'RoomStatsMessage',
  ControlMessage: 'ControlMessage',
  RoomMessage: 'RoomMessage',
  SocialMessage: 'SocialMessage',
};

const avatar = (user) => user?.avatar_thumb?.url_list?.[0] || '';

function toEvent(method, obj) {
  switch (method) {
    case 'ChatMessage':
      return {
        type: 'chat',
        user: obj.user?.nickname || '观众',
        avatar: avatar(obj.user),
        text: obj.content || '',
        time: obj.common?.create_time || 0,
      };
    case 'EmojiChatMessage':
      return {
        type: 'chat',
        user: obj.user?.nickname || '观众',
        avatar: avatar(obj.user),
        text: obj.default_content || obj.emoji_content?.default_pattern || '[表情]',
        time: obj.common?.create_time || 0,
        emoji: true,
      };
    case 'GiftMessage':
      return {
        type: 'gift',
        user: obj.user?.nickname || '观众',
        avatar: avatar(obj.user),
        gift: obj.gift?.name || '礼物',
        count: obj.repeat_count || obj.total_count || 1,
        diamond: obj.gift?.diamond_count || 0,
        time: obj.common?.create_time || 0,
      };
    case 'MemberMessage':
      return {
        type: 'enter',
        user: obj.user?.nickname || '观众',
        avatar: avatar(obj.user),
        action: obj.action,
        count: obj.member_count || 0,
        time: obj.common?.create_time || 0,
      };
    case 'LikeMessage':
      return {
        type: 'like',
        user: obj.user?.nickname || '观众',
        avatar: avatar(obj.user),
        count: obj.count || 1,
        total: obj.total || 0,
        time: obj.common?.create_time || 0,
      };
    case 'RoomUserSeqMessage':
      return {
        type: 'viewers',
        total: obj.total_user || obj.total || 0,
        total_str: obj.total_user_str || '',
        ranks: (obj.ranks || []).slice(0, 3).map((r) => ({
          user: r.user?.nickname || '',
          score: r.score || 0,
        })),
        time: obj.common?.create_time || 0,
      };
    case 'RoomStatsMessage':
      return {
        type: 'stats',
        online: obj.display_middle || obj.display_short || '',
        total: obj.display_value || 0,
        time: obj.common?.create_time || 0,
      };
    case 'ControlMessage':
      return { type: 'control', action: obj.action, text: obj.tips || '', time: obj.common?.create_time || 0 };
    case 'RoomMessage':
      return { type: 'notice', text: obj.content || '', time: obj.common?.create_time || 0 };
    case 'SocialMessage':
      return {
        type: 'social',
        user: obj.user?.nickname || '观众',
        avatar: avatar(obj.user),
        action: obj.action,
        target: obj.share_target || '',
        time: obj.common?.create_time || 0,
      };
    default:
      return null;
  }
}

export function decodeLiveResponse(buf) {
  const res = decode(new Uint8Array(buf), 'Response');
  if (!res) return { messages: [], cursor: '', internal_ext: '' };
  const messages = [];
  for (const m of res.messages || []) {
    const method = String(m.method || '').replace(/^Webcast/, '');
    const schema = METHOD_MAP[method];
    if (!schema || !m.payload) continue;
    try {
      const obj = decode(m.payload, schema);
      const event = obj ? toEvent(method, obj) : null;
      if (event) messages.push(event);
    } catch { /* ignore a malformed message, keep the stream alive */ }
  }
  return {
    messages,
    cursor: res.cursor || '',
    internal_ext: res.internal_ext || '',
    need_ack: !!res.need_ack,
    heartbeat: res.heartbeat_duration || 0,
  };
}
