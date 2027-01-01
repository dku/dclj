import { WsTransport } from "@ndn/ws-transport";
import { consume } from "@ndn/endpoint";
import { Data, Interest, LLVerify, Name, Component } from "@ndn/packet";
import { Encoder } from "@ndn/tlv";

// ---------------------------------------------------------------------------
// dclj three-node demo reader: browser (NDNts) -> fw2 -> fw1 -> producer.
// Full read of :k200000: head (Ed25519 via cert) -> FLIC index -> page,
// plus the root-to-page membership walk. Counts Interests, bytes, time per
// run, so the cold (empty CS) vs warm (CS hits) comparison is one click.
// ---------------------------------------------------------------------------

const WS_URL = "ws://127.0.0.1:29697";
const HEAD_NAME = "/dclj/n/dku/demo/v1";

// Fixed values for the demo key :k200000, computed in Clojure
// (SPEC.md placement vectors): hasheq = 0x135b81e9, p = bitreverse32.
const KEY = ":k200000";
const KEY_HASH = 0x135b81e9;
const KEY_P = 0x9781dac8;

const $status = document.querySelector("#status");
const $log = document.querySelector("#log");
const $runs = document.querySelector("#runs");
const $run = document.querySelector("#run");
const $ws = document.querySelector("#ws-url");

$ws.textContent = WS_URL;

let face = null;
let verifier = null;

function log(line) {
  const stamp = new Date().toISOString().slice(11, 23);
  $log.textContent += `[${stamp}] ${line}\n`;
  $log.scrollTop = $log.scrollHeight;
}

function setStatus(text, state) {
  $status.textContent = text;
  $status.dataset.state = state;
}

// ---------------------------------------------------------------------------
// bytes / TLV helpers
// ---------------------------------------------------------------------------

const td = new TextDecoder();
const te = new TextEncoder();

function hex(bytes) {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

async function sha256(bytes) {
  return new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
}

function bytesEq(a, b) {
  if (!a || !b || a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}

function concat(chunks) {
  let n = 0;
  for (const c of chunks) n += c.length;
  const out = new Uint8Array(n);
  let off = 0;
  for (const c of chunks) {
    out.set(c, off);
    off += c.length;
  }
  return out;
}

function beNum(bytes) {
  let n = 0;
  for (const b of bytes) n = n * 256 + b;
  return n;
}

function beU32(bytes, off) {
  return (
    ((bytes[off] << 24) | (bytes[off + 1] << 16) | (bytes[off + 2] << 8) | bytes[off + 3]) >>> 0
  );
}

function readU32(bytes, off) {
  return [beU32(bytes, off), off + 4];
}

// 253-style TLV (VarNumber): <253 one octet, 0xFD+2B, 0xFE+4B, 0xFF+8B
function readTlv(bytes, off) {
  let i = off;
  const b0 = bytes[i++];
  let type;
  if (b0 < 253) {
    type = b0;
  } else if (b0 === 253) {
    type = (bytes[i] << 8) | bytes[i + 1];
    i += 2;
  } else if (b0 === 254) {
    type = beNum(bytes.slice(i, i + 4));
    i += 4;
  } else {
    type = beNum(bytes.slice(i, i + 8));
    i += 8;
  }
  const l0 = bytes[i++];
  let len;
  if (l0 < 253) {
    len = l0;
  } else if (l0 === 253) {
    len = (bytes[i] << 8) | bytes[i + 1];
    i += 2;
  } else if (l0 === 254) {
    len = beNum(bytes.slice(i, i + 4));
    i += 4;
  } else {
    len = beNum(bytes.slice(i, i + 8));
    i += 8;
  }
  const value = bytes.slice(i, i + len);
  return { type, value, next: i + len };
}

function tlvParse(bytes) {
  const out = [];
  let off = 0;
  while (off < bytes.length) {
    const t = readTlv(bytes, off);
    out.push(t);
    off = t.next;
  }
  return out;
}

function tlvField(tlvs, type) {
  for (const t of tlvs) if (t.type === type) return t.value;
  return null;
}

// minimal big-endian octets (encodeInteger)
function minBE(n) {
  const out = [];
  do {
    out.unshift(n & 0xff);
    n = Math.floor(n / 256);
  } while (n > 0);
  return Uint8Array.from(out);
}

function bitrev32(x) {
  let r = 0;
  for (let i = 0; i < 32; i++) {
    r = (r << 1) | (x & 1);
    x >>>= 1;
  }
  return r >>> 0;
}

// ---------------------------------------------------------------------------
// names
// ---------------------------------------------------------------------------

function pctEncode(bytes) {
  return Array.from(bytes, (b) => `%${b.toString(16).padStart(2, "0")}`).join("");
}

// typed component in this NDNts version: Component.from("<type>=<%XX…>")
function typedComponent(type, valueBytes) {
  return Component.from(`${type}=${pctEncode(valueBytes)}`);
}

// NDN URI -> Name, with %XX-escaped typed components and the seg=N shorthand
function nameFromStr(uri) {
  const parts = [];
  for (const raw of uri.split("/")) {
    if (!raw) continue;
    if (raw.startsWith("%")) {
      const hexes = raw.slice(1).match(/[0-9a-fA-F]{2}/g) || [];
      const type = parseInt(hexes[0], 16);
      parts.push(typedComponent(type, Uint8Array.from(hexes.slice(1).map((h) => parseInt(h, 16)))));
    } else if (/^seg=\d+$/.test(raw)) {
      parts.push(typedComponent(0x32, minBE(parseInt(raw.slice(4), 10))));
    } else {
      parts.push(raw);
    }
  }
  return new Name(parts);
}

// Name TLV value -> component list: generic TLV 8 = string, typed = Component
function nameCompsFromTlv(nameValue) {
  const out = [];
  for (const t of tlvParse(nameValue)) {
    if (t.type === 8) out.push(td.decode(t.value));
    else out.push(typedComponent(t.type, t.value));
  }
  return out;
}

// ---------------------------------------------------------------------------
// fetching with counters
// ---------------------------------------------------------------------------

const counters = { interests: 0, bytes: 0, perStage: [] };

async function fetchName(name, label, opts = {}) {
  const interest = opts.canBePrefix
    ? new Interest(name, Interest.CanBePrefix)
    : new Interest(name);
  const t0 = performance.now();
  counters.interests++;
  log(`>I ${label} ${interest.name}`);
  const data = await consume(interest, { retx: 1, verifier, signal: opts.signal });
  const wireLen = Encoder.encode(data).length;
  counters.bytes += wireLen;
  const ms = performance.now() - t0;
  counters.perStage.push({ label, ms, bytes: wireLen });
  log(`<D ${label} ${data.name} (${data.content.length} B content, ${ms.toFixed(1)} ms)`);
  return data;
}

// ---------------------------------------------------------------------------
// Ed25519 verification via the head's certificate (spike pattern)
// ---------------------------------------------------------------------------

async function edVerify(webKey, input, sig) {
  const ok = await crypto.subtle.verify({ name: "Ed25519" }, webKey, sig, input);
  if (!ok) throw new Error("Ed25519 signature mismatch");
}

async function establishTrust(head) {
  // The head was fetched with a null verifier; now pin its key.
  const kl = head.sigInfo?.keyLocator?.name;
  if (!kl) throw new Error("head has no KeyLocator");
  const certInterest = new Interest(new Name(kl).append("self"), Interest.CanBePrefix);
  counters.interests++;
  log(`>I cert ${certInterest.name}`);
  const cert = await consume(certInterest, { retx: 1 });
  counters.bytes += Encoder.encode(cert).length;
  log(`<D cert ${cert.name} (${cert.content.length} bytes)`);
  if (cert.contentType !== 2) throw new Error(`cert ContentType ${cert.contentType} is not KEY(2)`);

  const webKey = await crypto.subtle.importKey(
    "spki", cert.content, { name: "Ed25519" }, false, ["verify"]);
  await cert[LLVerify.OP]((input, sig) => edVerify(webKey, input, sig));
  log("cert self-signature ok");

  const keyName = new Name(kl);
  verifier = {
    verify: async (pkt) => {
      const si = pkt.sigInfo;
      if (!si) return; // unsigned: content-addressed, callers check hashes
      if (si.type === 0) {
        // DigestSha256: SHA-256 of the signed portion must equal the signature
        await pkt[LLVerify.OP](async (input, sig) => {
          if (!bytesEq(await sha256(input), sig)) throw new Error("DigestSha256 mismatch");
        });
        return;
      }
      if (si.type === 5) {
        const pkl = si.keyLocator?.name;
        if (!pkl || !keyName.equals(pkl)) {
          throw new Error(`KeyLocator ${pkl ? pkl.toString() : "(none)"} is not ${keyName}`);
        }
        await pkt[LLVerify.OP]((input, sig) => edVerify(webKey, input, sig));
        return;
      }
      throw new Error(`unsupported SignatureType ${si.type}`);
    },
  };
  log(`trust established: KeyLocator must be ${keyName}`);
}

// ---------------------------------------------------------------------------
// FLIC manifest walking (port of src/dclj/flic.clj)
// ---------------------------------------------------------------------------

function parseNcdef(v) {
  let ncid = 0;
  let prefix = [];
  let suffixType = 0;
  for (const t of tlvParse(v)) {
    if (t.type === 0x115) ncid = beNum(t.value);
    if (t.type === 0x122) {
      const inner = readTlv(t.value, 0);
      if (inner.type === 7) prefix = nameCompsFromTlv(inner.value);
      for (const s of tlvParse(t.value)) {
        if (s.type === 0x123) suffixType = beNum(s.value);
      }
    }
  }
  return [ncid, { prefix, suffixType }];
}

function parseGroup(v) {
  let ncid = 0;
  let startSeg = 0;
  let subtreeDigest = null;
  const ptrs = [];
  for (const t of tlvParse(v)) {
    if (t.type === 0x11b) {
      for (const g of tlvParse(t.value)) {
        if (g.type === 0x115) ncid = beNum(g.value);
        else if (g.type === 0x132) startSeg = beNum(g.value);
        else if (g.type === 0x113) subtreeDigest = g.value;
      }
    } else if (t.type === 0x117) {
      for (const p of tlvParse(t.value)) {
        if (p.type === 0x11a) {
          const h = readTlv(p.value, 0);
          if (h.type === 0x01) ptrs.push({ hash: h.value });
        }
      }
    } else if (t.type === 0x118) {
      for (const blk of tlvParse(t.value)) {
        if (blk.type !== 0x119) continue;
        let hash = null;
        let size = null;
        let segId = null;
        for (const b of tlvParse(blk.value)) {
          if (b.type === 0x140) size = beNum(b.value);
          else if (b.type === 0x141) segId = beNum(b.value);
          else if (b.type === 0x11a) {
            const h = readTlv(b.value, 0);
            if (h.type === 0x01) hash = h.value;
          }
        }
        if (hash) ptrs.push({ hash, size, segId });
      }
    }
  }
  return { ncid, startSeg, subtreeDigest, ptrs };
}

function parseManifest(content) {
  const outer = readTlv(content, 0);
  if (outer.type !== 0x101) throw new Error(`manifest is not a Node (0x${outer.type.toString(16)})`);
  const ncdefs = new Map();
  const groups = [];
  for (const t of tlvParse(outer.value)) {
    if (t.type === 0x110) {
      for (const nd of tlvParse(t.value)) {
        if (nd.type === 0x114) {
          const [ncid, def] = parseNcdef(nd.value);
          ncdefs.set(ncid, def);
        }
      }
    } else if (t.type === 0x111) {
      groups.push(parseGroup(t.value));
    }
  }
  return { ncdefs, groups };
}

function childName(ncdefs, group, i) {
  const def = ncdefs.get(group.ncid);
  const ptr = group.ptrs[i];
  const seg = ptr.segId != null ? ptr.segId : group.startSeg + i;
  return new Name([...def.prefix, typedComponent(def.suffixType, minBE(seg))]);
}

async function walkFlic(rootName, rootData, rootDigestHex) {
  const chunks = [];
  let subtreeDigest = null;

  async function process(data, inherited) {
    const m = parseManifest(data.content);
    // NcDefs are inherited down the tree; interior manifests may not carry
    // the data NcDef themselves.
    const ncdefs = new Map([...inherited, ...m.ncdefs]);
    for (const g of m.groups) {
      if (!subtreeDigest && g.subtreeDigest) subtreeDigest = g.subtreeDigest;
      for (let i = 0; i < g.ptrs.length; i++) {
        const name = childName(ncdefs, g, i);
        const child = await fetchName(name, `flic ${hex(g.ptrs[i].hash).slice(0, 8)}`);
        const wire = Encoder.encode(child);
        if (!bytesEq(await sha256(wire), g.ptrs[i].hash)) {
          throw new Error(`FLIC child digest mismatch: ${hex(g.ptrs[i].hash).slice(0, 8)}`);
        }
        if (g.ncid === 2) await process(child, ncdefs);
        else chunks.push(child.content);
      }
    }
  }

  const rootWire = Encoder.encode(rootData);
  if (!bytesEq(await sha256(rootWire), rootDigestHex)) {
    throw new Error("FLIC root ImplicitDigest mismatch");
  }
  await process(rootData, new Map());
  const payload = concat(chunks);
  if (!bytesEq(await sha256(payload), subtreeDigest)) {
    throw new Error("FLIC payload does not match the root SubtreeDigest");
  }
  return { payload, subtreeDigest };
}

// ---------------------------------------------------------------------------
// index search + page decode + membership walk
// ---------------------------------------------------------------------------

function parseEntries(payload) {
  const entries = [];
  for (const t of tlvParse(payload)) {
    if (t.type !== 0x160) continue;
    const v = t.value;
    entries.push({
      lo: beU32(v, 0),
      hi: beU32(v, 4),
      hash: hex(v.slice(8, 40)),
      size: beU32(v, 40),
    });
  }
  return entries;
}

function findEntry(entries, p) {
  let lo = 0;
  let hi = entries.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    const e = entries[mid];
    if (p < e.lo) hi = mid;
    else if (p > e.hi) lo = mid + 1;
    else return e;
  }
  return null;
}

// Raw inline scalar encodings (tag byte + payload, NO TLV header) as used in
// page subtrees and block leaf entries (SPEC.md section 3.1).
function parseInlineScalar(bytes, off) {
  const tag = bytes[off];
  let o = off + 1;
  if (tag === 0) return { tag, value: null, next: o };
  if (tag === 1) return { tag, value: true, next: o };
  if (tag === 2) return { tag, value: false, next: o };
  if (tag === 3) {
    let n = 0n;
    for (let i = 0; i < 8; i++) n = (n << 8n) | BigInt(bytes[o + i]);
    if (bytes[o] & 0x80) n -= 1n << 64n;
    return { tag, value: Number(n), next: o + 8 };
  }
  if (tag === 5) {
    const len = beU32(bytes, o);
    o += 4;
    const s = td.decode(bytes.slice(o, o + len));
    o += len;
    return { tag, value: s, next: o };
  }
  if (tag === 6 || tag === 7) {
    const nsLen = beU32(bytes, o);
    o += 4;
    const ns = td.decode(bytes.slice(o, o + nsLen));
    o += nsLen;
    const nLen = beU32(bytes, o);
    o += 4;
    const name = td.decode(bytes.slice(o, o + nLen));
    o += nLen;
    return { tag, value: ns ? `${ns}/${name}` : name, next: o };
  }
  return { tag, value: `tag${tag}`, next: o };
}

function parseInlineScalarAt(bytes, off) {
  return parseInlineScalar(bytes, off);
}

// Decode the page (tag 40) and return the value for the bare key name, or null.
function decodePage(content, wantedBare) {
  const tag = content[0];
  if (tag !== 40) throw new Error(`page tag is ${tag}, expected 40`);
  const [count, cOff] = readU32(content, 1);
  let off = cOff;
  const dir = [];
  for (let i = 0; i < count; i++) {
    dir.push({
      hash: content.slice(off, off + 32),
      len: beU32(content, off + 32),
      lo: beU32(content, off + 36),
      hi: beU32(content, off + 40),
    });
    off += 44;
  }

  function decodeSubtree(bytes) {
    const tag = bytes[0];
    if (tag === 48) {
      // bitmap node, inlined: u32 bitmap, u32 count, entries
      const bitmap = beU32(bytes, 1);
      const [cnt, eOff] = readU32(bytes, 5);
      let o = eOff;
      for (let i = 0; i < cnt; i++) {
        const kind = bytes[o++];
        if (kind === 0) {
          const [len] = readU32(bytes, o);
          o += 4;
          const found = decodeSubtree(bytes.slice(o, o + len));
          if (found !== null) return found;
          o += len;
        } else {
          const k = parseInlineScalar(bytes, o);
          o = k.next;
          const v = parseInlineScalar(bytes, o);
          o = v.next;
          if (k.value === wantedBare) return v.value;
        }
      }
      return null;
    }
    if (tag === 49) {
      // array node, inlined: u8 count, 32 slots of u8 marker + [u32 len + payload]
      let o = 2;
      for (let i = 0; i < 32; i++) {
        const marker = bytes[o++];
        if (marker === 1) {
          const [len] = readU32(bytes, o);
          o += 4;
          const found = decodeSubtree(bytes.slice(o, o + len));
          if (found !== null) return found;
          o += len;
        }
      }
      return null;
    }
    if (tag === 50) {
      // collision node, inlined: u32 placement, u32 count, (key, value) pairs
      const [cnt, eOff] = readU32(bytes, 5);
      let o = eOff;
      for (let i = 0; i < cnt; i++) {
        const k = parseInlineScalar(bytes, o);
        o = k.next;
        const v = parseInlineScalar(bytes, o);
        o = v.next;
        if (k.value === wantedBare) return v.value;
      }
      return null;
    }
    return null;
  }

  for (const d of dir) {
    const found = decodeSubtree(content.slice(off, off + d.len));
    if (found !== null) return found;
    off += d.len;
  }
  return null;
}

// membership: root (19) -> n1 (16/17) -> n2 -> page
function rootChildHash(body) {
  // tag 19: u32 count, u8 hasNull, [null value TLV], u8 hasRoot, [32B]
  const hasNull = body[5];
  if (hasNull) {
    const nv = readTlv(body, 6);
    return body.slice(nv.next, nv.next + 32);
  }
  return body.slice(7, 39);
}

function nodeChildHash(body, idx) {
  const tag = body[0];
  if (tag === 16) {
    const bitmap = beU32(body, 1);
    const cnt = beU32(body, 5);
    let o = 9;
    const slots = [];
    for (let b = 0; b < 32; b++) if (bitmap & (1 << b)) slots.push(b);
    const hashes = new Map();
    for (let i = 0; i < cnt; i++) {
      const kind = body[o++];
      if (kind === 0) {
        hashes.set(slots[i], body.slice(o, o + 32));
        o += 32;
      } else {
        // raw-inline key then value
        const k = parseInlineScalar(body, o);
        o = k.next;
        const v = parseInlineScalar(body, o);
        o = v.next;
      }
    }
    return hashes.get(idx) || null;
  }
  if (tag === 17) {
    let o = 2;
    for (let i = 0; i < 32; i++) {
      const marker = body[o++];
      if (marker === 1) {
        const hash = body.slice(o, o + 32);
        o += 32;
        if (i === idx) return hash;
      }
    }
    return null;
  }
  return null;
}

function hexToBytes(s) {
  return Uint8Array.from(s.match(/../g).map((h) => parseInt(h, 16)));
}

// ---------------------------------------------------------------------------
// the read
// ---------------------------------------------------------------------------

async function readOnce(runNo, mode) {
  const t0 = performance.now();
  counters.interests = 0;
  counters.bytes = 0;
  counters.perStage = [];
  log(`--- run ${runNo} (${mode}) ---`);

  // 1. head (fetched with the null verifier), then pin its key via the cert
  const head = await fetchName(new Name(HEAD_NAME), "head");
  await establishTrust(head);
  await verifier.verify(head);
  log("head Ed25519 signature ok");
  if (head.contentType !== 1025) throw new Error(`head ContentType ${head.contentType}`);

  const tlvs = tlvParse(head.content);
  const root = hex(tlvField(tlvs, 0x153));
  const idxRoot = tlvField(tlvs, 0x154);
  const nEntries = beNum(tlvField(tlvs, 0x155));
  const cut = tlvField(tlvs, 0x157)[0];
  const merge = tlvField(tlvs, 0x158)[0];
  const nKeys = beNum(tlvField(tlvs, 0x15b));
  const rootNameStr = td.decode(tlvField(tlvs, 0x15e));
  log(`head: ${nKeys} keys, ${nEntries} index entries, cut ${cut}, merge ${merge}`);
  log(`root ${root.slice(0, 12)}…, index root name ${rootNameStr}`);

  // 2. FLIC index
  const rootName = nameFromStr(rootNameStr);
  const rootData = await fetchName(rootName, "flic root");
  const { payload } = await walkFlic(rootName, rootData, idxRoot);
  const entries = parseEntries(payload);
  log(`index: ${payload.length} bytes, ${entries.length} entries`);
  if (entries.length !== nEntries) throw new Error("index entry count mismatch");

  const entry = findEntry(entries, KEY_P);
  log(
    `${KEY} p(br)=${KEY_P.toString(16)} -> entry lo=${entry.lo.toString(16)} ` +
      `hi=${entry.hi.toString(16)} page ${entry.hash.slice(0, 12)}… (${entry.size} B)`,
  );

  // 3. page
  const page = await fetchName(new Name(`/dclj/b/${entry.hash}`), "page");
  if (!bytesEq(await sha256(page.content), hexToBytes(entry.hash))) {
    throw new Error("page digest mismatch");
  }
  const value = decodePage(page.content, "k200000");
  log(`page decoded: ${KEY} -> ${value} (page has ${page.content.length} bytes)`);
  if (value !== 200000) throw new Error(`page does not contain ${KEY} -> 200000`);

  // 4. membership walk
  const rootBlk = await fetchName(new Name(`/dclj/b/${root}`), "root");
  const n1h = rootChildHash(rootBlk.content);
  const idx1 = KEY_HASH & 31;
  const n1 = await fetchName(new Name(`/dclj/b/${hex(n1h)}`), "n1");
  const n2h = nodeChildHash(n1.content, idx1);
  if (!n2h) throw new Error("n1 has no child at slot " + idx1);
  const idx2 = (KEY_HASH >>> 5) & 31;
  const n2 = await fetchName(new Name(`/dclj/b/${hex(n2h)}`), "n2");
  const pageh = nodeChildHash(n2.content, idx2);
  log(
    `membership: root -> ${hex(n1h).slice(0, 8)} -> ${hex(n2h).slice(0, 8)} -> page` +
      (bytesEq(pageh, hexToBytes(entry.hash)) ? " [page referenced by cut parent]" : " [MISMATCH!]"),
  );

  const total = performance.now() - t0;
  const row = document.createElement("tr");
  row.innerHTML = `<td>${runNo}</td><td>${mode}</td><td>${counters.interests}</td>` +
    `<td>${counters.bytes.toLocaleString()}</td><td>${total.toFixed(0)}</td>`;
  $runs.querySelector("tbody").appendChild(row);
  log(
    `== run ${runNo} (${mode}): ${counters.interests} Interests, ` +
      `${counters.bytes.toLocaleString()} B, ${total.toFixed(0)} ms ==`,
  );
  setStatus(`run ${runNo} verified`, "ok");
  return { interests: counters.interests, bytes: counters.bytes, ms: total };
}

// ---------------------------------------------------------------------------
// boot
// ---------------------------------------------------------------------------

let runNo = 0;

async function connect() {
  log(`connecting ${WS_URL}`);
  face = await WsTransport.createFace({}, WS_URL);
  log("face open (forwarder 2)");
  setStatus("connected", "ok");
  $run.disabled = false;
}

$run.addEventListener("click", async () => {
  $run.disabled = true;
  try {
    runNo++;
    await readOnce(runNo, runNo === 1 ? "cold (empty CS)" : "warm (CS hits)");
  } catch (e) {
    setStatus(`error: ${e.message}`, "error");
    log(`ERROR ${e.message}`);
    console.error(e);
  } finally {
    $run.disabled = false;
  }
});

window.__dclj = { readOnce, connect, KEY, KEY_HASH, KEY_P };

const params = new URLSearchParams(location.search);
if (params.get("auto")) {
  connect()
    .then(async () => {
      const runs = parseInt(params.get("auto"), 10) || 2;
      for (let i = 0; i < runs; i++) {
        runNo++;
        await readOnce(runNo, i === 0 ? "cold (empty CS)" : "warm (CS hits)");
        await new Promise((r) => setTimeout(r, 400));
      }
      window.__dclj.done = true;
    })
    .catch((e) => {
      setStatus(`error: ${e.message}`, "error");
      log(`ERROR ${e.message}`);
    });
} else {
  connect().catch((e) => {
    setStatus(`error: ${e.message}`, "error");
    log(`ERROR ${e.message}`);
  });
}
