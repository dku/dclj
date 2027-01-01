var __create = Object.create;
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __getProtoOf = Object.getPrototypeOf;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __commonJS = (cb, mod) => function __require() {
  try {
    return mod || (0, cb[__getOwnPropNames(cb)[0]])((mod = { exports: {} }).exports, mod), mod.exports;
  } catch (e2) {
    throw mod = 0, e2;
  }
};
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toESM = (mod, isNodeMode, target) => (target = mod != null ? __create(__getProtoOf(mod)) : {}, __copyProps(
  // If the importer is in node compatibility mode or this is not an ESM
  // file that has been converted to a CommonJS file using a Babel-
  // compatible transform (i.e. "__esModule" has not been set), then set
  // "default" to the CommonJS "module.exports" for node compatibility.
  isNodeMode || !mod || !mod.__esModule ? __defProp(target, "default", { value: mod, enumerable: true }) : target,
  mod
));

// ../../../../../ndn-clojure/spike/node_modules/event-iterator/lib/event-iterator.js
var require_event_iterator = __commonJS({
  "../../../../../ndn-clojure/spike/node_modules/event-iterator/lib/event-iterator.js"(exports) {
    "use strict";
    Object.defineProperty(exports, "__esModule", { value: true });
    var EventQueue = class {
      constructor() {
        this.pullQueue = [];
        this.pushQueue = [];
        this.eventHandlers = {};
        this.isPaused = false;
        this.isStopped = false;
      }
      push(value) {
        if (this.isStopped)
          return;
        const resolution = { value, done: false };
        if (this.pullQueue.length) {
          const placeholder = this.pullQueue.shift();
          if (placeholder)
            placeholder.resolve(resolution);
        } else {
          this.pushQueue.push(Promise.resolve(resolution));
          if (this.highWaterMark !== void 0 && this.pushQueue.length >= this.highWaterMark && !this.isPaused) {
            this.isPaused = true;
            if (this.eventHandlers.highWater) {
              this.eventHandlers.highWater();
            } else if (console) {
              console.warn(`EventIterator queue reached ${this.pushQueue.length} items`);
            }
          }
        }
      }
      stop() {
        if (this.isStopped)
          return;
        this.isStopped = true;
        this.remove();
        for (const placeholder of this.pullQueue) {
          placeholder.resolve({ value: void 0, done: true });
        }
        this.pullQueue.length = 0;
      }
      fail(error) {
        if (this.isStopped)
          return;
        this.isStopped = true;
        this.remove();
        if (this.pullQueue.length) {
          for (const placeholder of this.pullQueue) {
            placeholder.reject(error);
          }
          this.pullQueue.length = 0;
        } else {
          const rejection = Promise.reject(error);
          rejection.catch(() => {
          });
          this.pushQueue.push(rejection);
        }
      }
      remove() {
        Promise.resolve().then(() => {
          if (this.removeCallback)
            this.removeCallback();
        });
      }
      [Symbol.asyncIterator]() {
        return {
          next: (value) => {
            const result = this.pushQueue.shift();
            if (result) {
              if (this.lowWaterMark !== void 0 && this.pushQueue.length <= this.lowWaterMark && this.isPaused) {
                this.isPaused = false;
                if (this.eventHandlers.lowWater) {
                  this.eventHandlers.lowWater();
                }
              }
              return result;
            } else if (this.isStopped) {
              return Promise.resolve({ value: void 0, done: true });
            } else {
              return new Promise((resolve, reject) => {
                this.pullQueue.push({ resolve, reject });
              });
            }
          },
          return: () => {
            this.isStopped = true;
            this.pushQueue.length = 0;
            this.remove();
            return Promise.resolve({ value: void 0, done: true });
          }
        };
      }
    };
    var EventIterator3 = class {
      constructor(listen, { highWaterMark = 100, lowWaterMark = 1 } = {}) {
        const queue = new EventQueue();
        queue.highWaterMark = highWaterMark;
        queue.lowWaterMark = lowWaterMark;
        queue.removeCallback = listen({
          push: (value) => queue.push(value),
          stop: () => queue.stop(),
          fail: (error) => queue.fail(error),
          on: (event, fn) => {
            queue.eventHandlers[event] = fn;
          }
        }) || (() => {
        });
        this[Symbol.asyncIterator] = () => queue[Symbol.asyncIterator]();
        Object.freeze(this);
      }
    };
    exports.EventIterator = EventIterator3;
    exports.default = EventIterator3;
  }
});

// ../../../../../ndn-clojure/spike/node_modules/event-iterator/lib/dom.js
var require_dom = __commonJS({
  "../../../../../ndn-clojure/spike/node_modules/event-iterator/lib/dom.js"(exports) {
    "use strict";
    Object.defineProperty(exports, "__esModule", { value: true });
    var event_iterator_1 = require_event_iterator();
    exports.EventIterator = event_iterator_1.EventIterator;
    function subscribe(event, options, evOptions) {
      return new event_iterator_1.EventIterator(({ push }) => {
        this.addEventListener(event, push, options);
        return () => this.removeEventListener(event, push, options);
      }, evOptions);
    }
    exports.subscribe = subscribe;
    exports.default = event_iterator_1.EventIterator;
  }
});

// ../../../../../ndn-clojure/spike/node_modules/buffer-compare/index.js
var require_buffer_compare = __commonJS({
  "../../../../../ndn-clojure/spike/node_modules/buffer-compare/index.js"(exports, module) {
    module.exports = function(a, b) {
      if (typeof a.compare === "function") return a.compare(b);
      if (a === b) return 0;
      var x = a.length;
      var y = b.length;
      var i = 0;
      var len = Math.min(x, y);
      while (i < len) {
        if (a[i] !== b[i]) break;
        ++i;
      }
      if (i !== len) {
        x = a[i];
        y = b[i];
      }
      if (x < y) return -1;
      if (y < x) return 1;
      return 0;
    };
  }
});

// ../../../../../ndn-clojure/spike/node_modules/obliterator/iterator.js
var require_iterator = __commonJS({
  "../../../../../ndn-clojure/spike/node_modules/obliterator/iterator.js"(exports, module) {
    function Iterator2(next) {
      if (typeof next !== "function")
        throw new Error("obliterator/iterator: expecting a function!");
      this.next = next;
    }
    if (typeof Symbol !== "undefined")
      Iterator2.prototype[Symbol.iterator] = function() {
        return this;
      };
    Iterator2.of = function() {
      var args = arguments, l = args.length, i = 0;
      return new Iterator2(function() {
        if (i >= l) return { done: true };
        return { done: false, value: args[i++] };
      });
    };
    Iterator2.empty = function() {
      var iterator = new Iterator2(function() {
        return { done: true };
      });
      return iterator;
    };
    Iterator2.fromSequence = function(sequence) {
      var i = 0, l = sequence.length;
      return new Iterator2(function() {
        if (i >= l) return { done: true };
        return { done: false, value: sequence[i++] };
      });
    };
    Iterator2.is = function(value) {
      if (value instanceof Iterator2) return true;
      return typeof value === "object" && value !== null && typeof value.next === "function";
    };
    module.exports = Iterator2;
  }
});

// ../../../../../ndn-clojure/spike/node_modules/obliterator/support.js
var require_support = __commonJS({
  "../../../../../ndn-clojure/spike/node_modules/obliterator/support.js"(exports) {
    exports.ARRAY_BUFFER_SUPPORT = typeof ArrayBuffer !== "undefined";
    exports.SYMBOL_SUPPORT = typeof Symbol !== "undefined";
  }
});

// ../../../../../ndn-clojure/spike/node_modules/obliterator/iter.js
var require_iter = __commonJS({
  "../../../../../ndn-clojure/spike/node_modules/obliterator/iter.js"(exports, module) {
    var Iterator2 = require_iterator();
    var support = require_support();
    var ARRAY_BUFFER_SUPPORT = support.ARRAY_BUFFER_SUPPORT;
    var SYMBOL_SUPPORT = support.SYMBOL_SUPPORT;
    function iterOrNull(target) {
      if (typeof target === "string" || Array.isArray(target) || ARRAY_BUFFER_SUPPORT && ArrayBuffer.isView(target))
        return Iterator2.fromSequence(target);
      if (typeof target !== "object" || target === null) return null;
      if (SYMBOL_SUPPORT && typeof target[Symbol.iterator] === "function")
        return target[Symbol.iterator]();
      if (typeof target.next === "function") return target;
      return null;
    }
    module.exports = function iter(target) {
      var iterator = iterOrNull(target);
      if (!iterator)
        throw new Error(
          "obliterator: target is not iterable nor a valid iterator."
        );
      return iterator;
    };
  }
});

// ../../../../../ndn-clojure/spike/node_modules/obliterator/filter.js
var require_filter = __commonJS({
  "../../../../../ndn-clojure/spike/node_modules/obliterator/filter.js"(exports, module) {
    var Iterator2 = require_iterator();
    var iter = require_iter();
    module.exports = function filter3(target, predicate) {
      var iterator = iter(target);
      var step;
      return new Iterator2(function() {
        do {
          step = iterator.next();
        } while (!step.done && !predicate(step.value));
        return step;
      });
    };
  }
});

// ../../../../../ndn-clojure/spike/node_modules/retry/lib/retry_operation.js
var require_retry_operation = __commonJS({
  "../../../../../ndn-clojure/spike/node_modules/retry/lib/retry_operation.js"(exports, module) {
    function RetryOperation(timeouts, options) {
      if (typeof options === "boolean") {
        options = { forever: options };
      }
      this._originalTimeouts = JSON.parse(JSON.stringify(timeouts));
      this._timeouts = timeouts;
      this._options = options || {};
      this._maxRetryTime = options && options.maxRetryTime || Infinity;
      this._fn = null;
      this._errors = [];
      this._attempts = 1;
      this._operationTimeout = null;
      this._operationTimeoutCb = null;
      this._timeout = null;
      this._operationStart = null;
      this._timer = null;
      if (this._options.forever) {
        this._cachedTimeouts = this._timeouts.slice(0);
      }
    }
    module.exports = RetryOperation;
    RetryOperation.prototype.reset = function() {
      this._attempts = 1;
      this._timeouts = this._originalTimeouts.slice(0);
    };
    RetryOperation.prototype.stop = function() {
      if (this._timeout) {
        clearTimeout(this._timeout);
      }
      if (this._timer) {
        clearTimeout(this._timer);
      }
      this._timeouts = [];
      this._cachedTimeouts = null;
    };
    RetryOperation.prototype.retry = function(err) {
      if (this._timeout) {
        clearTimeout(this._timeout);
      }
      if (!err) {
        return false;
      }
      var currentTime = (/* @__PURE__ */ new Date()).getTime();
      if (err && currentTime - this._operationStart >= this._maxRetryTime) {
        this._errors.push(err);
        this._errors.unshift(new Error("RetryOperation timeout occurred"));
        return false;
      }
      this._errors.push(err);
      var timeout = this._timeouts.shift();
      if (timeout === void 0) {
        if (this._cachedTimeouts) {
          this._errors.splice(0, this._errors.length - 1);
          timeout = this._cachedTimeouts.slice(-1);
        } else {
          return false;
        }
      }
      var self = this;
      this._timer = setTimeout(function() {
        self._attempts++;
        if (self._operationTimeoutCb) {
          self._timeout = setTimeout(function() {
            self._operationTimeoutCb(self._attempts);
          }, self._operationTimeout);
          if (self._options.unref) {
            self._timeout.unref();
          }
        }
        self._fn(self._attempts);
      }, timeout);
      if (this._options.unref) {
        this._timer.unref();
      }
      return true;
    };
    RetryOperation.prototype.attempt = function(fn, timeoutOps) {
      this._fn = fn;
      if (timeoutOps) {
        if (timeoutOps.timeout) {
          this._operationTimeout = timeoutOps.timeout;
        }
        if (timeoutOps.cb) {
          this._operationTimeoutCb = timeoutOps.cb;
        }
      }
      var self = this;
      if (this._operationTimeoutCb) {
        this._timeout = setTimeout(function() {
          self._operationTimeoutCb();
        }, self._operationTimeout);
      }
      this._operationStart = (/* @__PURE__ */ new Date()).getTime();
      this._fn(this._attempts);
    };
    RetryOperation.prototype.try = function(fn) {
      console.log("Using RetryOperation.try() is deprecated");
      this.attempt(fn);
    };
    RetryOperation.prototype.start = function(fn) {
      console.log("Using RetryOperation.start() is deprecated");
      this.attempt(fn);
    };
    RetryOperation.prototype.start = RetryOperation.prototype.try;
    RetryOperation.prototype.errors = function() {
      return this._errors;
    };
    RetryOperation.prototype.attempts = function() {
      return this._attempts;
    };
    RetryOperation.prototype.mainError = function() {
      if (this._errors.length === 0) {
        return null;
      }
      var counts = {};
      var mainError = null;
      var mainErrorCount = 0;
      for (var i = 0; i < this._errors.length; i++) {
        var error = this._errors[i];
        var message = error.message;
        var count = (counts[message] || 0) + 1;
        counts[message] = count;
        if (count >= mainErrorCount) {
          mainError = error;
          mainErrorCount = count;
        }
      }
      return mainError;
    };
  }
});

// ../../../../../ndn-clojure/spike/node_modules/retry/lib/retry.js
var require_retry = __commonJS({
  "../../../../../ndn-clojure/spike/node_modules/retry/lib/retry.js"(exports) {
    var RetryOperation = require_retry_operation();
    exports.operation = function(options) {
      var timeouts = exports.timeouts(options);
      return new RetryOperation(timeouts, {
        forever: options && (options.forever || options.retries === Infinity),
        unref: options && options.unref,
        maxRetryTime: options && options.maxRetryTime
      });
    };
    exports.timeouts = function(options) {
      if (options instanceof Array) {
        return [].concat(options);
      }
      var opts = {
        retries: 10,
        factor: 2,
        minTimeout: 1 * 1e3,
        maxTimeout: Infinity,
        randomize: false
      };
      for (var key in options) {
        opts[key] = options[key];
      }
      if (opts.minTimeout > opts.maxTimeout) {
        throw new Error("minTimeout is greater than maxTimeout");
      }
      var timeouts = [];
      for (var i = 0; i < opts.retries; i++) {
        timeouts.push(this.createTimeout(i, opts));
      }
      if (options && options.forever && !timeouts.length) {
        timeouts.push(this.createTimeout(i, opts));
      }
      timeouts.sort(function(a, b) {
        return a - b;
      });
      return timeouts;
    };
    exports.createTimeout = function(attempt, opts) {
      var random = opts.randomize ? Math.random() + 1 : 1;
      var timeout = Math.round(random * Math.max(opts.minTimeout, 1) * Math.pow(opts.factor, attempt));
      timeout = Math.min(timeout, opts.maxTimeout);
      return timeout;
    };
    exports.wrap = function(obj, options, methods) {
      if (options instanceof Array) {
        methods = options;
        options = null;
      }
      if (!methods) {
        methods = [];
        for (var key in obj) {
          if (typeof obj[key] === "function") {
            methods.push(key);
          }
        }
      }
      for (var i = 0; i < methods.length; i++) {
        var method = methods[i];
        var original = obj[method];
        obj[method] = function retryWrapper(original2) {
          var op = exports.operation(options);
          var args = Array.prototype.slice.call(arguments, 1);
          var callback = args.pop();
          args.push(function(err) {
            if (op.retry(err)) {
              return;
            }
            if (err) {
              arguments[0] = op.mainError();
            }
            callback.apply(this, arguments);
          });
          op.attempt(function() {
            original2.apply(obj, args);
          });
        }.bind(obj, original);
        obj[method].options = options;
      }
    };
  }
});

// ../../../../../ndn-clojure/spike/node_modules/retry/index.js
var require_retry2 = __commonJS({
  "../../../../../ndn-clojure/spike/node_modules/retry/index.js"(exports, module) {
    module.exports = require_retry();
  }
});

// ../../../../../ndn-clojure/spike/node_modules/it-keepalive/node_modules/get-iterator/index.js
var require_get_iterator = __commonJS({
  "../../../../../ndn-clojure/spike/node_modules/it-keepalive/node_modules/get-iterator/index.js"(exports, module) {
    module.exports = function getIterator2(obj) {
      if (obj) {
        if (typeof obj[Symbol.iterator] === "function") {
          return obj[Symbol.iterator]();
        }
        if (typeof obj[Symbol.asyncIterator] === "function") {
          return obj[Symbol.asyncIterator]();
        }
        if (typeof obj.next === "function") {
          return obj;
        }
      }
      throw new Error("argument is not an iterator or iterable");
    };
  }
});

// ../../../../../ndn-clojure/spike/node_modules/it-keepalive/index.js
var require_it_keepalive = __commonJS({
  "../../../../../ndn-clojure/spike/node_modules/it-keepalive/index.js"(exports, module) {
    var getIterator2 = require_get_iterator();
    var KEEP_ALIVE = {};
    module.exports = (getKeepAliveValue, options) => {
      options = options || {};
      return (source) => {
        source = getIterator2(source);
        let sourceNext;
        return {
          [Symbol.asyncIterator]() {
            return this;
          },
          async next() {
            while (true) {
              if (!sourceNext) {
                sourceNext = source.next();
              }
              let timer;
              const timeout = new Promise((resolve) => {
                timer = setTimeout(() => resolve({ value: KEEP_ALIVE }), options.timeout || 1e3);
              });
              const { done, value } = await Promise.race([timeout, sourceNext]);
              clearTimeout(timer);
              if (done) return { done };
              if (value === KEEP_ALIVE) {
                if (!options.shouldKeepAlive || options.shouldKeepAlive()) {
                  return { value: getKeepAliveValue() };
                }
                continue;
              }
              sourceNext = null;
              return { value };
            }
          },
          return() {
            if (source.return) return source.return();
          }
        };
      };
    };
  }
});

// ../../../../../ndn-clojure/spike/node_modules/tslib/tslib.es6.mjs
function __importDefault(mod) {
  return mod && mod.__esModule ? mod : { default: mod };
}

// ../../../../../ndn-clojure/spike/node_modules/@ndn/fw/lib/packet_browser.js
var FwPacket;
(function(FwPacket2) {
  function create(l3, token, congestionMark) {
    return { l3, token, congestionMark };
  }
  FwPacket2.create = create;
  function isEncodable({ reject, cancel }) {
    return !reject && !cancel;
  }
  FwPacket2.isEncodable = isEncodable;
})(FwPacket || (FwPacket = {}));
var RejectInterest = class {
  reject;
  l3;
  token;
  constructor(reject, l3, token) {
    this.reject = reject;
    this.l3 = l3;
    this.token = token;
  }
};
var CancelInterest = class {
  l3;
  token;
  constructor(l3, token) {
    this.l3 = l3;
    this.token = token;
  }
  cancel = true;
};

// ../../../../../ndn-clojure/spike/node_modules/@shigen/polyfill-symbol-dispose/dist/module/symbol-dispose.js
function polyfill(name) {
  if (!Object.getOwnPropertyDescriptor(Symbol, name)) {
    Object.defineProperty(Symbol, name, {
      value: /* @__PURE__ */ Symbol(`@shigen/polyfill-symbol-dispose:Symbol.${name}`),
      configurable: false,
      enumerable: false,
      writable: false
    });
  }
}
polyfill("dispose");
polyfill("asyncDispose");

// ../../../../../ndn-clojure/spike/node_modules/@ndn/util/lib/polyfill_browser.js
if (!crypto.subtle && !globalThis.isSecureContext) {
  Object.defineProperty(crypto, "subtle", {
    configurable: true,
    get() {
      console.error("NDNts depends on Web Crypto but it is unavailable because this webpage is not delivered securely, see https://mdn.io/SecureContext");
      return void 0;
    }
  });
}

// ../../../../../ndn-clojure/spike/node_modules/tiny-invariant/dist/esm/tiny-invariant.js
var isProduction = false;
var prefix = "Invariant failed";
function invariant(condition, message) {
  if (condition) {
    return;
  }
  if (isProduction) {
    throw new Error(prefix);
  }
  var provided = typeof message === "function" ? message() : message;
  var value = provided ? "".concat(prefix, ": ").concat(provided) : prefix;
  throw new Error(value);
}

// ../../../../../ndn-clojure/spike/node_modules/@ndn/util/lib/platform_browser.js
function concatBuffers(list, totalLength) {
  totalLength ??= list.reduce((l, { byteLength }) => l + byteLength, 0);
  const c = new Uint8Array(totalLength);
  let offset = 0;
  for (const part of list) {
    c.set(part, offset);
    offset += part.byteLength;
  }
  invariant(offset === totalLength);
  return c;
}
var console2 = globalThis.console;

// ../../../../../ndn-clojure/spike/node_modules/@ndn/util/lib/buffer_browser.js
function asArrayBufferView(T, a) {
  if (a instanceof T) {
    return a;
  }
  if ("buffer" in a) {
    return new T(a.buffer, a.byteOffset, a.byteLength);
  }
  return new T(a);
}
function asDataView(a) {
  return asArrayBufferView(DataView, a);
}
function asBufferSource(a) {
  if (a.buffer instanceof ArrayBuffer) {
    return a;
  }
  return new Uint8Array(a);
}

// ../../../../../ndn-clojure/spike/node_modules/@ndn/util/lib/crypto_browser.js
async function sha256(input) {
  const digest = await crypto.subtle.digest("SHA-256", asBufferSource(input));
  return new Uint8Array(digest);
}

// ../../../../../ndn-clojure/spike/node_modules/@ndn/util/lib/iter_browser.js
var import_event_iterator = __toESM(require_dom(), 1);
var EventIterator = __importDefault(import_event_iterator.default).default;
function pushable() {
  let q;
  const ei = new EventIterator((queue) => {
    q = queue;
  }, { highWaterMark: Infinity });
  const it = ei[Symbol.asyncIterator]();
  invariant(!!q);
  return {
    [Symbol.asyncIterator]: () => it,
    push: q.push,
    stop: q.stop,
    fail: q.fail
  };
}
async function* safeIter(iterable, onError) {
  try {
    yield* iterable;
  } catch (err) {
    onError?.(err);
  }
}
async function* flatMapOnce(f, iterable) {
  for await (const item of iterable) {
    yield* f(item);
  }
}
function getOrInsert(ct, key, make) {
  let value = ct.get(key);
  if (value === void 0) {
    ct.set(key, value = make());
  }
  return value;
}
function evict(capacity, ct, deleteCallback) {
  invariant(capacity >= 0);
  for (const key of ct.keys()) {
    if (ct.size <= capacity) {
      break;
    }
    deleteCallback?.(key);
    ct.delete(key);
  }
}

// ../../../../../ndn-clojure/spike/node_modules/@ndn/util/lib/event_browser.js
function trackEventListener(target) {
  const m = /* @__PURE__ */ new Map();
  const { addEventListener, removeEventListener } = target;
  Object.defineProperties(target, {
    addEventListener: {
      configurable: true,
      value(...args) {
        const [evt, fn] = args;
        const record = getOrInsert(m, evt, () => [0, /* @__PURE__ */ new WeakSet()]);
        if (!record[1].has(fn)) {
          record[1].add(fn);
          ++record[0];
        }
        addEventListener.call(this, ...args);
      }
    },
    removeEventListener: {
      configurable: true,
      value(...args) {
        removeEventListener.call(this, ...args);
        const [evt, fn] = args;
        const record = m.get(evt);
        if (!record) {
          return;
        }
        if (record[1].delete(fn)) {
          --record[0];
        }
        if (record[0] === 0) {
          m.delete(evt);
        }
      }
    }
  });
  return new Proxy({}, {
    get(target2, prop) {
      void target2;
      return m.has(prop);
    }
  });
}

// ../../../../../ndn-clojure/spike/node_modules/@ndn/util/lib/key-map_browser.js
var KeyMap = class {
  keyOf;
  /**
   * Constructor.
   * @param keyOf - Function to transform input key to indexable key.
   */
  constructor(keyOf2) {
    this.keyOf = keyOf2;
  }
  m = /* @__PURE__ */ new Map();
  get size() {
    return this.m.size;
  }
  has(key) {
    return this.m.has(this.keyOf(key));
  }
  get(key) {
    return this.m.get(this.keyOf(key))?.[1];
  }
  set(key, value) {
    this.m.set(this.keyOf(key), [key, value]);
    return this;
  }
  delete(key) {
    return this.m.delete(this.keyOf(key));
  }
  [Symbol.iterator]() {
    return this.m.values();
  }
};
var KeyMultiSet = class {
  /**
   * Constructor.
   * @param keyOf - Function to transform input key to indexable key.
   */
  constructor(keyOf2) {
    this.m = new KeyMap(keyOf2);
  }
  m;
  size_ = 0;
  /** Number of distinct keys. */
  get dimension() {
    return this.m.size;
  }
  /** Number of values. */
  get size() {
    return this.size_;
  }
  /** Count occurrences of a key. */
  count(key) {
    return this.m.get(key) ?? 0;
  }
  /**
   * Add a key.
   * @returns Number of occurrences after the operation.
   */
  add(key) {
    const n = this.count(key) + 1;
    this.m.set(key, n);
    ++this.size_;
    return n;
  }
  /**
   * Remove a key.
   * No-op if key does not exist.
   * @returns Number of occurrences after the operation.
   */
  remove(key) {
    let n = this.count(key);
    if (n === 0) {
      return n;
    }
    --this.size_;
    --n;
    if (n === 0) {
      this.m.delete(key);
    } else {
      this.m.set(key, n);
    }
    return n;
  }
  /** Iterate over key and number of occurrences. */
  multiplicities() {
    return this.m[Symbol.iterator]();
  }
};

// ../../../../../ndn-clojure/spike/node_modules/@ndn/util/lib/number_browser.js
function constrain(n, typeName, arg3, arg4) {
  const [min = 0, max = Number.MAX_SAFE_INTEGER] = arg4 === void 0 ? [0, arg3] : [arg3, arg4];
  if (!(Number.isInteger(n) && n >= min && n <= max)) {
    throw new RangeError(`${n} is not an integer or out of ${typeName} valid range`);
  }
  return n;
}

// ../../../../../ndn-clojure/spike/node_modules/@ndn/util/lib/string_browser.js
var INT2HEX = {};
for (let b = 0; b <= 255; ++b) {
  INT2HEX[b] = b.toString(16).padStart(2, "0").toUpperCase();
}
var HEX2INT = {};
for (let b = 0; b <= 15; ++b) {
  const ch = b.toString(16);
  HEX2INT[ch.toLowerCase()] = b;
  HEX2INT[ch.toUpperCase()] = b;
}
function toHex(buf) {
  let s = "";
  for (const b of buf) {
    s += INT2HEX[b];
  }
  return s;
}
(function(toHex2) {
  toHex2.TABLE = INT2HEX;
})(toHex || (toHex = {}));
function fromHex(s) {
  const b = new Uint8Array(s.length / 2);
  for (let i = 0; i < b.length; ++i) {
    b[i] = HEX2INT[s[i * 2]] << 4 | HEX2INT[s[i * 2 + 1]];
  }
  return b;
}
(function(fromHex2) {
  fromHex2.TABLE = HEX2INT;
})(fromHex || (fromHex = {}));
var textEncoder = new TextEncoder();
var textDecoder = new TextDecoder();
function toUtf8(s) {
  return textEncoder.encode(s);
}
function fromUtf8(buf) {
  return textDecoder.decode(buf);
}

// ../../../../../ndn-clojure/spike/node_modules/@ndn/util/lib/timer_browser.js
function randomJitter(r, x = 1) {
  r = Math.max(0, Math.min(r, 1));
  if (r === 0) {
    return () => x;
  }
  const min = 1 - r;
  const distance = 2 * r;
  return () => x * (min + distance * Math.random());
}
(function(randomJitter2) {
  function between(min, max) {
    const distance = max - min;
    invariant(distance >= 0);
    if (distance === 0) {
      return () => min;
    }
    return () => min + distance * Math.random();
  }
  randomJitter2.between = between;
})(randomJitter || (randomJitter = {}));

// ../../../../../ndn-clojure/spike/node_modules/@ndn/util/lib/mod_browser.js
var crypto2 = globalThis.crypto;

// ../../../../../ndn-clojure/spike/node_modules/typescript-event-target/dist/index.mjs
var e = class extends EventTarget {
  dispatchTypedEvent(e2, t) {
    return super.dispatchEvent(t);
  }
};

// ../../../../../ndn-clojure/spike/node_modules/@ndn/packet/lib/name/algo_browser.js
function* lpm(name, get) {
  const prefixes = [""];
  let s = "";
  for (const comp of name.comps) {
    s += toHex(comp.tlv);
    prefixes.push(s);
  }
  let prefix2;
  while ((prefix2 = prefixes.pop()) !== void 0) {
    const entry = get(prefix2);
    if (entry !== void 0) {
      yield entry;
    }
  }
}

// ../../../../../ndn-clojure/spike/node_modules/@ndn/packet/lib/an_browser.js
var TT = {
  Name: 7,
  GenericNameComponent: 8,
  ImplicitSha256DigestComponent: 1,
  ParametersSha256DigestComponent: 2,
  Interest: 5,
  CanBePrefix: 33,
  MustBeFresh: 18,
  ForwardingHint: 30,
  Nonce: 10,
  InterestLifetime: 12,
  HopLimit: 34,
  AppParameters: 36,
  ISigInfo: 44,
  ISigValue: 46,
  Data: 6,
  MetaInfo: 20,
  ContentType: 24,
  FreshnessPeriod: 25,
  FinalBlock: 26,
  Content: 21,
  DSigInfo: 22,
  DSigValue: 23,
  SigType: 27,
  KeyLocator: 28,
  KeyDigest: 29,
  SigNonce: 38,
  SigTime: 40,
  SigSeqNum: 42,
  ValidityPeriod: 253,
  NotBefore: 254,
  NotAfter: 255,
  Nack: 800,
  NackReason: 801
};
var SigType = {
  Sha256: 0,
  Sha256WithRsa: 1,
  Sha256WithEcdsa: 3,
  HmacWithSha256: 4,
  Ed25519: 5,
  Null: 200
};
var NackReason = {
  Congestion: 50,
  Duplicate: 100,
  NoRoute: 150
};

// ../../../../../ndn-clojure/spike/node_modules/@ndn/tlv/lib/nni_browser.js
var Nni1 = class {
  n;
  constructor(n) {
    this.n = n;
  }
  encodeTo(encoder) {
    encoder.prependRoom(1)[0] = this.n;
  }
};
var Nni2 = class {
  n;
  constructor(n) {
    this.n = n;
  }
  encodeTo(encoder) {
    asDataView(encoder.prependRoom(2)).setUint16(0, this.n);
  }
};
var Nni4 = class {
  n;
  constructor(n) {
    this.n = n;
  }
  encodeTo(encoder) {
    asDataView(encoder.prependRoom(4)).setUint32(0, this.n);
  }
};
var Nni8Number = class {
  n;
  constructor(n) {
    this.n = n;
  }
  encodeTo(encoder) {
    const dv = asDataView(encoder.prependRoom(8));
    dv.setUint32(0, this.n / 4294967296);
    dv.setUint32(4, this.n);
  }
};
var Nni8Big = class {
  n;
  constructor(n) {
    this.n = n;
  }
  encodeTo(encoder) {
    asDataView(encoder.prependRoom(8)).setBigUint64(0, this.n);
  }
};
function decode32(dv) {
  switch (dv.byteLength) {
    case 1: {
      return dv.getUint8(0);
    }
    case 2: {
      return dv.getUint16(0);
    }
    case 4: {
      return dv.getUint32(0);
    }
  }
  throw new Error("incorrect TLV-LENGTH of NNI");
}
var EncodeNniClass = {
  1: Nni1,
  2: Nni2,
  4: Nni4,
  8: Nni8Number
};
function NNI(n, { len, unsafe = false } = {}) {
  if (len) {
    if (len === 8 && typeof n === "bigint") {
      return new Nni8Big(n);
    }
    return new EncodeNniClass[len](Number(n));
  }
  if (typeof n === "bigint") {
    switch (true) {
      case n < 0x100000000n: {
        n = Number(n);
        break;
      }
      case n <= 0xffffffffffffffffn: {
        return new Nni8Big(n);
      }
      default: {
        throw new RangeError("NNI is too large");
      }
    }
  }
  switch (true) {
    case n < 0: {
      throw new RangeError("NNI cannot be negative");
    }
    case n < 256: {
      return new Nni1(n);
    }
    case n < 65536: {
      return new Nni2(n);
    }
    case n < 4294967296: {
      return new Nni4(n);
    }
    case n <= (unsafe ? 18446744073709552e3 : Number.MAX_SAFE_INTEGER): {
      return new Nni8Number(n);
    }
    default: {
      throw new RangeError("NNI is too large");
    }
  }
}
(function(NNI2) {
  function isValidLength(len) {
    return !!EncodeNniClass[len];
  }
  NNI2.isValidLength = isValidLength;
  function decode(value, { len, big = false, unsafe = false } = {}) {
    if (len && value.byteLength !== len) {
      throw new Error(`incorrect TLV-LENGTH of NNI${len}`);
    }
    const dv = asDataView(value);
    if (big) {
      return dv.byteLength === 8 ? dv.getBigUint64(0) : BigInt(decode32(dv));
    }
    if (dv.byteLength === 8) {
      const n = dv.getUint32(0) * 4294967296 + dv.getUint32(4);
      if (!unsafe && !Number.isSafeInteger(n)) {
        throw new RangeError(`NNI is too large ${toHex(value)}`);
      }
      return n;
    }
    return decode32(dv);
  }
  NNI2.decode = decode;
})(NNI || (NNI = {}));

// ../../../../../ndn-clojure/spike/node_modules/@ndn/tlv/lib/decoder_browser.js
var DecodedTlv = class {
  type;
  buf;
  offsetT;
  offsetV;
  offsetE;
  get length() {
    return this.offsetE - this.offsetV;
  }
  get value() {
    return this.buf.subarray(this.offsetV, this.offsetE);
  }
  get tlv() {
    return this.buf.subarray(this.offsetT, this.offsetE);
  }
  get size() {
    return this.offsetE - this.offsetT;
  }
  get decoder() {
    return new Decoder(this.tlv);
  }
  get vd() {
    return new Decoder(this.value);
  }
  get nni() {
    return NNI.decode(this.value);
  }
  get nniBig() {
    return NNI.decode(this.value, { big: true });
  }
  get text() {
    return fromUtf8(this.value);
  }
  get before() {
    return this.buf.subarray(0, this.offsetT);
  }
  get after() {
    return this.buf.subarray(this.offsetE);
  }
  constructor(type, buf, offsetT, offsetV, offsetE) {
    this.type = type;
    this.buf = buf;
    this.offsetT = offsetT;
    this.offsetV = offsetV;
    this.offsetE = offsetE;
  }
};
var Decoder = class {
  input;
  constructor(input) {
    this.input = input;
    this.dv = asDataView(input);
  }
  dv;
  offset = 0;
  /** Determine whether end of input has been reached. */
  get eof() {
    return this.offset >= this.input.length;
  }
  /**
   * Ensure EOF has been reached.
   *
   * @throws Error
   * Thrown if EOF has not been reached.
   */
  throwUnlessEof() {
    if (!this.eof) {
      throw new Error("junk after end of TLV");
    }
  }
  /**
   * Read the next TLV structure from input.
   * @returns TLV structure.
   *
   * @throws Error
   * Thrown if there isn't a complete TLV structure in the input.
   */
  read() {
    const offsetT = this.offset;
    const type = this.readVarNum();
    const length = this.readVarNum();
    const offsetV = this.offset;
    if (length === void 0 || (this.offset += length) > this.input.length) {
      throw new Error(`TLV at offset ${offsetT} is incomplete`);
    }
    return new DecodedTlv(type, this.input, offsetT, offsetV, this.offset);
  }
  /** Read a Decodable object. */
  decode(d) {
    return d.decodeFrom(this);
  }
  /**
   * Read a variable-size number.
   * @returns The number up to uint32 or `undefined` if there isn't a complete number.
   */
  readVarNum() {
    if (this.eof) {
      return void 0;
    }
    switch (this.input[this.offset]) {
      case 253: {
        this.offset += 3;
        if (this.offset > this.input.length) {
          return void 0;
        }
        return this.dv.getUint16(this.offset - 2);
      }
      case 254: {
        this.offset += 5;
        if (this.offset > this.input.length) {
          return void 0;
        }
        return this.dv.getUint32(this.offset - 4);
      }
      case 255: {
        return void 0;
      }
      default: {
        this.offset += 1;
        return this.input[this.offset - 1];
      }
    }
  }
};
(function(Decoder2) {
  function decode(input, d) {
    const decoder = new Decoder2(input);
    const res = d.decodeFrom(decoder);
    decoder.throwUnlessEof();
    return res;
  }
  Decoder2.decode = decode;
})(Decoder || (Decoder = {}));

// ../../../../../ndn-clojure/spike/node_modules/@ndn/tlv/lib/encoder_browser.js
function sizeofVarNum(n) {
  if (n < 253) {
    return 1;
  }
  if (n <= 65535) {
    return 3;
  }
  if (n <= 4294967295) {
    return 5;
  }
  throw new Error("VAR-NUMBER is too large");
}
function writeVarNum(room, dv, off, n) {
  if (n < 253) {
    room[off++] = n;
  } else if (n <= 65535) {
    room[off++] = 253;
    dv.setUint16(off, n);
  } else {
    room[off++] = 254;
    dv.setUint32(off, n);
  }
}
var Encoder = class _Encoder {
  constructor(initSize = 2048) {
    this.buf = new ArrayBuffer(initSize);
    this.off = initSize;
  }
  buf;
  off;
  /** Return encoding output size. */
  get size() {
    return this.buf.byteLength - this.off;
  }
  /** Obtain encoding output. */
  get output() {
    return new Uint8Array(this.buf, this.off);
  }
  /**
   * Make room to prepend an object.
   * @param sizeofObject - Object size.
   * @returns Room to write object.
   */
  prependRoom(sizeofObject) {
    if (this.off < sizeofObject) {
      this.grow(sizeofObject);
    }
    this.off -= sizeofObject;
    return new Uint8Array(this.buf, this.off, sizeofObject);
  }
  /** Prepend TLV-TYPE and TLV-LENGTH. */
  prependTypeLength(tlvType, tlvLength) {
    const sizeofT = sizeofVarNum(tlvType);
    const sizeofL = sizeofVarNum(tlvLength);
    const room = this.prependRoom(sizeofT + sizeofL);
    const dv = asDataView(room);
    writeVarNum(room, dv, 0, tlvType);
    writeVarNum(room, dv, sizeofT, tlvLength);
  }
  /**
   * Prepend TLV-VALUE.
   *
   * @remarks
   * Elements are prepended in the reverse order, so that they would appear in the output
   * in the same order as the parameter order.
   */
  prependValue(...tlvValue) {
    for (let i = tlvValue.length - 1; i >= 0; --i) {
      this.encode(tlvValue[i]);
    }
  }
  prependTlv(tlvType, arg2, ...tlvValue) {
    const hasOmitEmpty = arg2 === _Encoder.OmitEmpty;
    if (!hasOmitEmpty) {
      tlvValue.unshift(arg2);
    }
    const sizeBefore = this.size;
    this.prependValue(...tlvValue);
    const tlvLength = this.size - sizeBefore;
    if (tlvLength > 0 || !hasOmitEmpty) {
      this.prependTypeLength(tlvType, tlvLength);
    }
  }
  /** Prepend `Encodable`. */
  encode(obj) {
    if (obj instanceof Uint8Array) {
      this.prependRoom(obj.length).set(obj);
    } else if (typeof obj?.encodeTo === "function") {
      obj.encodeTo(this);
    } else if (Array.isArray(obj)) {
      if (typeof obj[0] === "number") {
        this.prependTlv(...obj);
      } else {
        this.prependValue(...obj);
      }
    } else {
      invariant(obj === void 0 || obj === false, "obj is not Encodable");
    }
  }
  grow(sizeofRoom) {
    const sizeofGrowth = 2048 + sizeofRoom;
    const buf = new ArrayBuffer(sizeofGrowth + this.size);
    new Uint8Array(buf, sizeofGrowth).set(this.output);
    this.buf = buf;
    this.off = sizeofGrowth;
  }
};
(function(Encoder2) {
  Encoder2.OmitEmpty = /* @__PURE__ */ Symbol("@ndn/tlv#OmitEmpty");
  function encode(obj, initBufSize) {
    const encoder = new Encoder2(initBufSize);
    encoder.encode(obj);
    return encoder.output;
  }
  Encoder2.encode = encode;
  function extract(obj, cb) {
    return {
      encodeTo(encoder) {
        const sizeBefore = encoder.size;
        encoder.encode(obj);
        cb(encoder.output.subarray(0, encoder.size - sizeBefore));
      }
    };
  }
  Encoder2.extract = extract;
})(Encoder || (Encoder = {}));

// ../../../../../ndn-clojure/spike/node_modules/@ndn/tlv/lib/string_browser.js
function printTT(tlvType) {
  const s = tlvType.toString(16).toUpperCase();
  if (tlvType < 253) {
    return `0x${s.padStart(2, "0")}`;
  }
  if (tlvType <= 65535) {
    return `0x${s.padStart(4, "0")}`;
  }
  return `0x${s.padStart(8, "0")}`;
}

// ../../../../../ndn-clojure/spike/node_modules/@ndn/tlv/lib/ev-decoder_browser.js
var AUTO_ORDER_SKIP = 100;
function nest(evd) {
  return (target, { decoder }) => {
    evd.decode(target, decoder);
  };
}
function isCritical(tt) {
  return tt <= 31 || tt % 2 === 1;
}
var EvDecoder = class _EvDecoder {
  typeName;
  topTT;
  rules = /* @__PURE__ */ new Map();
  requiredTT = /* @__PURE__ */ new Set();
  nextOrder = AUTO_ORDER_SKIP;
  isCritical = isCritical;
  unknownHandler;
  /** Callbacks before decoding TLV-VALUE. */
  beforeObservers = [];
  /** Callbacks after decoding TLV-VALUE. */
  afterObservers = [];
  /**
   * Constructor.
   * @param typeName - type name, used in error messages.
   * @param topTT - If specified, the top-level TLV-TYPE will be checked to be in this list.
   */
  constructor(typeName, topTT = []) {
    this.typeName = typeName;
    this.topTT = typeof topTT === "number" ? [topTT] : topTT;
  }
  applyDefaultsToRuleOptions({ order = this.nextOrder += AUTO_ORDER_SKIP, required = false, repeat = false } = {}) {
    return { order, required, repeat };
  }
  /**
   * Add a decoding rule.
   * @param tt - TLV-TYPE to match this rule.
   * @param cb - Callback or nested EvDecoder to handle element TLV.
   * @param opts - Additional rule options.
   */
  add(tt, cb, opts = {}) {
    const ro = this.applyDefaultsToRuleOptions(opts);
    invariant(!this.rules.has(tt), "duplicate rule for same TLV-TYPE");
    this.rules.set(tt, {
      ...ro,
      cb: cb instanceof _EvDecoder ? nest(cb) : cb
    });
    if (ro.required) {
      this.requiredTT.add(tt);
    }
    return this;
  }
  /** Set callback to determine whether TLV-TYPE is critical. */
  setIsCritical(cb) {
    this.isCritical = cb;
    return this;
  }
  /** Set callback to handle unknown elements. */
  setUnknown(cb) {
    this.unknownHandler = cb;
    return this;
  }
  /** Decode TLV to target object. */
  decode(target, decoder) {
    const topTlv = decoder.read();
    if (this.topTT.length > 0 && !this.topTT.includes(topTlv.type)) {
      throw new Error(`TLV-TYPE ${printTT(topTlv.type)} is not ${this.typeName}`);
    }
    return this.decodeV(target, topTlv.vd, topTlv);
  }
  /** Decode TLV-VALUE to target object. */
  decodeValue(target, vd) {
    return this.decodeV(target, vd);
  }
  decodeV(target, vd, topTlv) {
    for (const cb of this.beforeObservers) {
      cb(target, topTlv);
    }
    let currentOrder = 0;
    const foundTT = /* @__PURE__ */ new Set();
    const missingTT = new Set(this.requiredTT);
    while (!vd.eof) {
      const tlv = vd.read();
      const tt = tlv.type;
      const rule = this.rules.get(tt);
      if (!rule) {
        if (!this.unknownHandler?.(target, tlv, currentOrder)) {
          this.handleUnrecognized(tt, "unknown");
        }
        continue;
      }
      if (currentOrder > rule.order) {
        this.handleUnrecognized(tt, "out of order");
        continue;
      }
      currentOrder = rule.order;
      if (!rule.repeat && foundTT.has(tt)) {
        throw new Error(`TLV-TYPE ${printTT(tt)} cannot repeat in ${this.typeName}`);
      }
      foundTT.add(tt);
      missingTT.delete(tt);
      rule.cb(target, tlv);
    }
    if (missingTT.size > 0) {
      throw new Error(`TLV-TYPE ${Array.from(missingTT, printTT).join(",")} missing in ${this.typeName}`);
    }
    for (const cb of this.afterObservers) {
      cb(target, topTlv);
    }
    return target;
  }
  handleUnrecognized(tt, reason) {
    if (this.isCritical(tt)) {
      throw new Error(`TLV-TYPE ${printTT(tt)} is ${reason} in ${this.typeName}`);
    }
  }
};
(function(EvDecoder2) {
  EvDecoder2.neverCritical = () => false;
  EvDecoder2.alwaysCritical = () => true;
})(EvDecoder || (EvDecoder = {}));

// ../../../../../ndn-clojure/spike/node_modules/@ndn/tlv/lib/impl-field_browser.js
function makeField(tt, key, type, opts, evd) {
  const fo = evd.applyDefaultsToRuleOptions(opts);
  evd.add(tt, fo.repeat ? (t, tlv) => t[key].push(type.decode(tlv)) : (t, tlv) => t[key] = type.decode(tlv), fo);
  const { asString: itemAsString = (value) => `${value}` } = type;
  if (fo.repeat) {
    return {
      ...fo,
      tt,
      key,
      newValue: () => [],
      *encode(vec) {
        for (const item of vec) {
          yield type.encode(item);
        }
      },
      *asString(vec) {
        if (vec.length === 0) {
          return;
        }
        let delim = ` ${key}=[`;
        for (const item of vec) {
          yield `${delim}${itemAsString(item)}`;
          delim = ", ";
        }
        yield "]";
      }
    };
  }
  return {
    ...fo,
    tt,
    key,
    newValue: fo.required ? type.newValue : () => void 0,
    *encode(v) {
      if (v !== void 0) {
        yield type.encode(v);
      }
    },
    asString: function* (v) {
      if (v !== void 0) {
        yield ` ${key}=${itemAsString(v)}`;
      }
    }
  };
}
function sortFields(fields) {
  fields.sort(({ order: a }, { order: b }) => a - b);
}
function encodeFields(fields, obj) {
  const elements = [];
  for (const { tt, key, encode } of fields) {
    for (const value of encode(obj[key])) {
      elements.push([tt, value]);
    }
  }
  return elements;
}

// ../../../../../ndn-clojure/spike/node_modules/@ndn/tlv/lib/extensible_browser.js
var RECORDS = /* @__PURE__ */ new WeakMap();
function getOrCreateRecord(obj) {
  return getOrInsert(RECORDS, obj, () => ({}));
}
var Extensible;
(function(Extensible2) {
  Extensible2.TAG = /* @__PURE__ */ Symbol("@ndn/tlv#Extensible");
  function cloneRecord(dst, src) {
    const record = RECORDS.get(src);
    if (record !== void 0) {
      RECORDS.set(dst, record);
    }
  }
  Extensible2.cloneRecord = cloneRecord;
  function defineGettersSetters(typ, exts) {
    for (const [prop, tt] of Object.entries(exts)) {
      Object.defineProperty(typ.prototype, prop, {
        enumerable: true,
        get() {
          return Extension.get(this, tt);
        },
        set(value) {
          if (value === void 0) {
            Extension.clear(this, tt);
          } else {
            Extension.set(this, tt, value);
          }
        }
      });
    }
  }
  Extensible2.defineGettersSetters = defineGettersSetters;
})(Extensible || (Extensible = {}));
var Extension;
(function(Extension2) {
  function get(obj, tt) {
    return RECORDS.get(obj)?.[`ext_${tt}`];
  }
  Extension2.get = get;
  function set(obj, tt, value) {
    getOrCreateRecord(obj)[`ext_${tt}`] = value;
  }
  Extension2.set = set;
  function clear(obj, tt) {
    delete RECORDS.get(obj)?.[`ext_${tt}`];
  }
  Extension2.clear = clear;
})(Extension || (Extension = {}));
var ExtensionRegistry = class {
  hasUnrecognized = false;
  evd = new EvDecoder("ExtensionRegistry").setUnknown(() => {
    this.hasUnrecognized = true;
    return false;
  }).setIsCritical(EvDecoder.neverCritical);
  fields = [];
  /** Add an extension. */
  register = (tt, type, opts = {}) => {
    opts.order ??= tt;
    this.fields.push(makeField(tt, `ext_${tt}`, type, opts, this.evd));
    sortFields(this.fields);
  };
  /** UnknownElementCallback for EvDecoder. */
  decodeUnknown = (target, tlv) => {
    const record = getOrCreateRecord(target);
    this.hasUnrecognized = false;
    this.evd.decodeValue(record, tlv.decoder);
    return !this.hasUnrecognized;
  };
  /** Encode extension fields. */
  encode(source) {
    const record = RECORDS.get(source);
    if (!record) {
      return [];
    }
    return encodeFields(this.fields, record);
  }
};

// ../../../../../ndn-clojure/spike/node_modules/@ndn/packet/lib/name/component_browser.js
var import_buffer_compare = __toESM(require_buffer_compare(), 1);
var bufferCompare = __importDefault(import_buffer_compare.default).default;
function assertType(t) {
  return constrain(t, "Component TLV-TYPE", 1, 65535);
}
var CHAR_ENCODE = {};
for (let b = 0; b <= 255; ++b) {
  const s = String.fromCodePoint(b);
  CHAR_ENCODE[b] = /[\w.~-]/i.test(s) ? s : `%${toHex.TABLE[b]}`;
}
var CODEPOINT_PERCENT = "%".codePointAt(0);
var CODEPOINT_PERIOD = ".".codePointAt(0);
var encoderHeadroom = 10;
var Component = class _Component {
  static decodeFrom(decoder) {
    const { tlv } = decoder.read();
    return new _Component(tlv);
  }
  /** Parse from URI representation, or return existing Component. */
  static from(input) {
    if (input instanceof _Component) {
      return input;
    }
    let type = TT.GenericNameComponent;
    let posValue = 0;
    const posEqual = input.indexOf("=");
    if (posEqual >= 1) {
      try {
        type = assertType(Number.parseInt(input, 10));
        posValue = posEqual + 1;
      } catch {
      }
    }
    const maxLength = input.length - posValue;
    const encoder = new Encoder(encoderHeadroom + maxLength);
    const value = encoder.prependRoom(maxLength);
    let length = 0;
    let hasNonPeriods = false;
    for (let i = posValue; i < input.length; ) {
      let b = input.codePointAt(i);
      hasNonPeriods ||= b !== CODEPOINT_PERIOD;
      if (b === CODEPOINT_PERCENT) {
        b = fromHex.TABLE[input[i + 1]] << 4 | fromHex.TABLE[input[i + 2]];
        i += 3;
      } else {
        ++i;
      }
      value[length++] = b;
    }
    if (!hasNonPeriods && length >= 3) {
      length -= 3;
    }
    return new _Component(type, encoder, length);
  }
  constructor(arg1 = TT.GenericNameComponent, arg2, length) {
    if (arg1 instanceof Uint8Array) {
      this.tlv = arg1;
      const decoder = new Decoder(arg1);
      ({ type: this.type, value: this.value } = decoder.read());
      decoder.throwUnlessEof();
    } else {
      this.type = arg1;
      let encoder;
      let tailroom = 0;
      if (arg2 instanceof Encoder) {
        encoder = arg2;
        tailroom = encoder.size - length;
      } else {
        const value = typeof arg2 === "string" ? toUtf8(arg2) : arg2;
        length = value?.length ?? 0;
        encoder = new Encoder(encoderHeadroom + length);
        encoder.encode(value);
      }
      encoder.prependTypeLength(this.type, length);
      this.tlv = encoder.output;
      if (tailroom !== 0) {
        this.tlv = this.tlv.subarray(0, -tailroom);
      }
      this.value = this.tlv.subarray(this.tlv.length - length);
    }
    assertType(this.type);
  }
  /** Whole TLV. */
  tlv;
  /** TLV-TYPE. */
  type;
  /** TLV-VALUE. */
  value;
  /** TLV-LENGTH. */
  get length() {
    return this.value.length;
  }
  /** TLV-VALUE interpreted as UTF-8 string. */
  get text() {
    return fromUtf8(this.value);
  }
  /** Get URI string. */
  toString() {
    let s = `${this.type}=`;
    let hasNonPeriods = false;
    for (const b of this.value) {
      hasNonPeriods ||= b !== CODEPOINT_PERIOD;
      s += CHAR_ENCODE[b];
    }
    if (!hasNonPeriods) {
      s += "...";
    }
    return s;
  }
  encodeTo(encoder) {
    encoder.encode(this.tlv);
  }
  /** Determine if component follows a naming convention. */
  is(convention) {
    return convention.match(this);
  }
  /** Convert with naming convention. */
  as(convention) {
    invariant(convention.match(this), "component does not follow convention");
    return convention.parse(this);
  }
  /** Compare this component with other. */
  compare(other) {
    return _Component.compare(this, _Component.from(other));
  }
  /** Determine if this component equals other. */
  equals(other) {
    return this.compare(other) === _Component.CompareResult.EQUAL;
  }
};
(function(Component2) {
  let CompareResult;
  (function(CompareResult2) {
    CompareResult2[CompareResult2["LT"] = -2] = "LT";
    CompareResult2[CompareResult2["EQUAL"] = 0] = "EQUAL";
    CompareResult2[CompareResult2["GT"] = 2] = "GT";
  })(CompareResult = Component2.CompareResult || (Component2.CompareResult = {}));
  function compare(lhs, rhs) {
    return 2 * Math.sign(lhs.type - rhs.type || lhs.length - rhs.length || bufferCompare(lhs.value, rhs.value));
  }
  Component2.compare = compare;
})(Component || (Component = {}));

// ../../../../../ndn-clojure/spike/node_modules/@ndn/packet/lib/name/digest-comp_browser.js
var DIGEST_LENGTH = 32;
var DigestComp = class {
  tt;
  altUriPrefix;
  altUriRegex;
  constructor(tt, altUriPrefix) {
    this.tt = tt;
    this.altUriPrefix = altUriPrefix;
    this.altUriRegex = new RegExp(`^${altUriPrefix}=([0-9a-fA-F]{${2 * DIGEST_LENGTH}})$`);
  }
  match(comp) {
    return comp.type === this.tt && comp.length === DIGEST_LENGTH;
  }
  create(v) {
    if (v.length !== DIGEST_LENGTH) {
      throw new Error(`digest length must be ${DIGEST_LENGTH}`);
    }
    return new Component(this.tt, v);
  }
  parse(comp) {
    return comp.value;
  }
  toAltUri(comp) {
    return `${this.altUriPrefix}=${toHex(comp.value).toLowerCase()}`;
  }
  fromAltUri(input) {
    const m = this.altUriRegex.exec(input);
    if (!m) {
      return void 0;
    }
    return new Component(this.tt, fromHex(m[1]));
  }
};
var ImplicitDigestComp = class extends DigestComp {
  /** Remove ImplicitDigest if present at last component. */
  strip(name) {
    if (name.get(-1)?.is(this)) {
      return name.getPrefix(-1);
    }
    return name;
  }
};
var ImplicitDigest = new ImplicitDigestComp(TT.ImplicitSha256DigestComponent, "sha256digest");
var ParamsDigestPlaceHolder = class extends Component {
};
var ParamsDigestComp = class extends DigestComp {
  /** ParamsDigest placeholder during Interest encoding. */
  PLACEHOLDER = new ParamsDigestPlaceHolder(this.tt, "placeholder");
  /** Determine if comp is a ParamsDigest placeholder. */
  isPlaceholder(comp) {
    return comp instanceof ParamsDigestPlaceHolder;
  }
  /** Find ParamsDigest or placeholder in name. */
  findIn(name, matchPlaceholder = true) {
    return name.comps.findIndex((comp) => this.match(comp) || matchPlaceholder && this.isPlaceholder(comp));
  }
};
var ParamsDigest = new ParamsDigestComp(TT.ParametersSha256DigestComponent, "params-sha256");

// ../../../../../ndn-clojure/spike/node_modules/@ndn/packet/lib/name/name_browser.js
var Name = class _Name {
  static decodeFrom(decoder) {
    const { value } = decoder.read();
    return new _Name(value);
  }
  /**
   * Create Name from Name or Name URI.
   *
   * @remarks
   * This is more efficient than `new Name(input)` if input is already a Name.
   */
  static from(input) {
    return input instanceof _Name ? input : new _Name(input);
  }
  constructor(arg1, parseComponent = Component.from) {
    if (arg1 === void 0) {
      this.valueEncoderBufSize = 0;
    } else if (arg1 instanceof _Name) {
      this.comps = arg1.comps;
      this.value_ = arg1.value_;
      this.uri_ = arg1.uri_;
      this.hex_ = arg1.hex_;
    } else if (typeof arg1 === "string") {
      for (const comp of arg1.replace(/^(?:ndn:)?\/*/, "").split("/")) {
        if (comp !== "") {
          this.comps.push(parseComponent(comp));
        }
      }
      this.valueEncoderBufSize = arg1.length + 4 * this.comps.length;
    } else if (Array.isArray(arg1)) {
      this.comps = Array.from(arg1, Component.from);
    } else if (arg1 instanceof Uint8Array) {
      this.value_ = arg1;
      const decoder = new Decoder(this.value_);
      while (!decoder.eof) {
        this.comps.push(decoder.decode(Component));
      }
    }
  }
  /** List of name components. */
  comps = [];
  valueEncoderBufSize;
  value_;
  uri_;
  hex_;
  /** Number of name components. */
  get length() {
    return this.comps.length;
  }
  /** Name TLV-VALUE. */
  get value() {
    this.value_ ??= Encoder.encode(this.comps, this.valueEncoderBufSize ?? 256);
    return this.value_;
  }
  /** Name TLV-VALUE hexadecimal representation, good for map keys. */
  get valueHex() {
    this.hex_ ??= toHex(this.value);
    return this.hex_;
  }
  /**
   * Retrieve i-th component.
   * @param i - Component index. Negative number counts from the end.
   * @returns i-th component, or `undefined` if it does not exist.
   */
  get(i) {
    return this.comps.at(i);
  }
  /**
   * Retrieve i-th component.
   * @param i - Component index. Negative number counts from the end.
   * @returns i-th component.
   *
   * @throws RangeError
   * Thrown if i-th component does not exist.
   */
  at(i) {
    const comp = this.get(i);
    if (!comp) {
      throw new RangeError(`component ${i} out of range`);
    }
    return comp;
  }
  /** Get URI string. */
  toString() {
    this.uri_ ??= `/${this.comps.map((comp) => comp.toString()).join("/")}`;
    return this.uri_;
  }
  /** Get sub name `[begin,end)`. */
  slice(begin, end) {
    return new _Name(this.comps.slice(begin, end));
  }
  /** Get prefix of `n` components. */
  getPrefix(n) {
    return this.slice(0, n);
  }
  append(...args) {
    let suffix;
    if (args.length === 2 && typeof args[0].create === "function") {
      suffix = [args[0].create(args[1])];
    } else {
      suffix = args;
    }
    return new _Name([...this.comps, ...suffix]);
  }
  /** Return a copy of Name with i-th component replaced with `comp`. */
  replaceAt(i, comp) {
    return new _Name(this.comps.toSpliced(i, 1, comp));
  }
  /** Compare with other name. */
  compare(other) {
    return _Name.compare(this, _Name.from(other));
  }
  /** Determine if this name equals other. */
  equals(other) {
    other = _Name.from(other);
    if (this.hex_ !== void 0 && other.hex_ !== void 0) {
      return this.hex_ === other.hex_;
    }
    return this.length === other.length && comparePrefix(this, other, this.length) === _Name.CompareResult.EQUAL;
  }
  /** Determine if this name is a prefix of other. */
  isPrefixOf(other) {
    other = _Name.from(other);
    if (this.hex_ !== void 0 && other.hex_ !== void 0) {
      return other.hex_.startsWith(this.hex_);
    }
    return this.length <= other.length && comparePrefix(this, other, this.length) === _Name.CompareResult.EQUAL;
  }
  encodeTo(encoder) {
    if (this.value_) {
      encoder.prependTlv(TT.Name, this.value_);
    } else {
      encoder.prependTlv(TT.Name, ...this.comps);
    }
  }
};
(function(Name2) {
  function isNameLike(obj) {
    return obj instanceof Name2 || typeof obj === "string";
  }
  Name2.isNameLike = isNameLike;
  let CompareResult;
  (function(CompareResult2) {
    CompareResult2[CompareResult2["LT"] = -2] = "LT";
    CompareResult2[CompareResult2["LPREFIX"] = -1] = "LPREFIX";
    CompareResult2[CompareResult2["EQUAL"] = 0] = "EQUAL";
    CompareResult2[CompareResult2["RPREFIX"] = 1] = "RPREFIX";
    CompareResult2[CompareResult2["GT"] = 2] = "GT";
  })(CompareResult = Name2.CompareResult || (Name2.CompareResult = {}));
  function compare(lhs, rhs) {
    const commonSize = Math.min(lhs.length, rhs.length);
    const cmp = comparePrefix(lhs, rhs, commonSize);
    if (cmp !== CompareResult.EQUAL) {
      return cmp;
    }
    if (lhs.length > commonSize) {
      return CompareResult.RPREFIX;
    }
    if (rhs.length > commonSize) {
      return CompareResult.LPREFIX;
    }
    return CompareResult.EQUAL;
  }
  Name2.compare = compare;
})(Name || (Name = {}));
function comparePrefix(lhs, rhs, n) {
  for (let i = 0; i < n; ++i) {
    const cmp = lhs.comps[i].compare(rhs.comps[i]);
    if (cmp !== Component.CompareResult.EQUAL) {
      return cmp;
    }
  }
  return Name.CompareResult.EQUAL;
}

// ../../../../../ndn-clojure/spike/node_modules/@ndn/packet/lib/name/name-map_browser.js
function keyOf(nameOrHex) {
  return typeof nameOrHex === "string" ? nameOrHex : nameOrHex.valueHex;
}
var NameMap = class extends KeyMap {
  constructor() {
    super(keyOf);
  }
};
var NameMultiSet = class extends KeyMultiSet {
  constructor() {
    super(keyOf);
  }
};

// ../../../../../ndn-clojure/spike/node_modules/@ndn/packet/lib/fwhint_browser.js
var EVD = new EvDecoder("FwHint").add(TT.Name, (t, { decoder }) => t.push(decoder.decode(Name)), { repeat: true });
var FwHint = class _FwHint {
  static decodeValue(vd) {
    const t = new _FwHint();
    EVD.decodeValue(t.delegations, vd);
    return t;
  }
  constructor(arg) {
    if (Array.isArray(arg)) {
      for (const name of arg) {
        this.delegations.push(Name.from(name));
      }
    } else if (Name.isNameLike(arg)) {
      this.delegations = [Name.from(arg)];
    } else if (arg instanceof _FwHint) {
      this.delegations = [...arg.delegations];
    }
  }
  delegations = [];
  encodeTo(encoder) {
    encoder.prependTlv(TT.ForwardingHint, Encoder.OmitEmpty, ...this.delegations);
  }
};

// ../../../../../ndn-clojure/spike/node_modules/@ndn/packet/lib/impl-public-fields_browser.js
var FIELDS = /* @__PURE__ */ Symbol("@ndn/packet#FIELDS");
function definePublicFields(typ, fieldDefs) {
  for (const [field, clearing] of Object.entries(fieldDefs)) {
    Object.defineProperty(typ.prototype, field, {
      enumerable: true,
      get() {
        return this[FIELDS][field];
      },
      set(v) {
        const f = this[FIELDS];
        f[field] = v;
        for (const c of clearing) {
          f[c] = void 0;
        }
      }
    });
  }
}

// ../../../../../ndn-clojure/spike/node_modules/@ndn/packet/lib/key-locator_browser.js
var EVD2 = new EvDecoder("KeyLocator", TT.KeyLocator).add(TT.Name, (t, { value }) => t.name = new Name(value)).add(TT.KeyDigest, (t, { value }) => t.digest = value);
var KeyLocator = class _KeyLocator {
  static decodeFrom(decoder) {
    return EVD2.decode(new _KeyLocator(), decoder);
  }
  constructor(...args) {
    for (const arg of args) {
      if (Name.isNameLike(arg)) {
        this.name = Name.from(arg);
      } else if (arg instanceof Uint8Array) {
        this.digest = arg;
      } else if (arg instanceof _KeyLocator) {
        Object.assign(this, arg);
      } else {
        throw new Error("unknown KeyLocator constructor argument");
      }
    }
  }
  name;
  digest;
  encodeTo(encoder) {
    encoder.prependTlv(TT.KeyLocator, Encoder.OmitEmpty, this.name, [TT.KeyDigest, Encoder.OmitEmpty, this.digest]);
  }
};
(function(KeyLocator2) {
  function isCtorArg(arg) {
    return arg instanceof KeyLocator2 || Name.isNameLike(arg) || arg instanceof Uint8Array;
  }
  KeyLocator2.isCtorArg = isCtorArg;
  function mustGetName(kl) {
    const name = kl?.name;
    if (!name) {
      throw new Error("KeyLocator does not have name");
    }
    return name;
  }
  KeyLocator2.mustGetName = mustGetName;
})(KeyLocator || (KeyLocator = {}));

// ../../../../../ndn-clojure/spike/node_modules/@ndn/packet/lib/validity-period_browser.js
var timestampRe = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})$/;
function decodeTimestamp(str) {
  const match = timestampRe.exec(str);
  if (!match) {
    throw new Error("invalid ISO8601 compact timestamp");
  }
  const [y, m, d, h, i, s] = match.slice(1).map((c) => Number.parseInt(c, 10));
  return Date.UTC(y, m - 1, d, h, i, s);
}
function encodeTimestamp(timestamp) {
  const dt = new Date(timestamp);
  const p = (f, size = 2, add = 0) => (add + dt[`getUTC${f}`]()).toString().padStart(size, "0");
  return `${p("FullYear", 4)}${p("Month", 2, 1)}${p("Date")}T${p("Hours")}${p("Minutes")}${p("Seconds")}`;
}
var EVD3 = new EvDecoder("ValidityPeriod", TT.ValidityPeriod).add(TT.NotBefore, (t, { text }) => t.notBefore = decodeTimestamp(text), { required: true }).add(TT.NotAfter, (t, { text }) => t.notAfter = decodeTimestamp(text), { required: true });
var ValidityPeriod = class _ValidityPeriod {
  static decodeFrom(decoder) {
    return EVD3.decode(new _ValidityPeriod(), decoder);
  }
  constructor(notBefore = 0, notAfter = 0) {
    this.notBefore = Number(notBefore);
    this.notAfter = Number(notAfter);
  }
  notBefore;
  notAfter;
  encodeTo(encoder) {
    return encoder.prependTlv(TT.ValidityPeriod, [TT.NotBefore, toUtf8(encodeTimestamp(this.notBefore))], [TT.NotAfter, toUtf8(encodeTimestamp(this.notAfter))]);
  }
  /** Determine whether the specified timestamp is within validity period. */
  includes(t) {
    t = Number(t);
    return this.notBefore <= t && t <= this.notAfter;
  }
  /** Determine whether this validity period equals another. */
  equals({ notBefore, notAfter }) {
    return this.notBefore === notBefore && this.notAfter === notAfter;
  }
  /** Compute the intersection of this and other validity periods. */
  intersect(...validityPeriods) {
    return new _ValidityPeriod(Math.max(this.notBefore, ...validityPeriods.map(({ notBefore }) => notBefore)), Math.min(this.notAfter, ...validityPeriods.map(({ notAfter }) => notAfter)));
  }
  toString() {
    return `${encodeTimestamp(this.notBefore)}-${encodeTimestamp(this.notAfter)}`;
  }
};
(function(ValidityPeriod2) {
  ValidityPeriod2.MAX = new ValidityPeriod2(5401098e5, 253402300799e3);
  function daysFromNow(n) {
    const notBefore = Date.now();
    const notAfter = new Date(notBefore);
    notAfter.setUTCDate(notAfter.getUTCDate() + n);
    return new ValidityPeriod2(notBefore, notAfter);
  }
  ValidityPeriod2.daysFromNow = daysFromNow;
})(ValidityPeriod || (ValidityPeriod = {}));

// ../../../../../ndn-clojure/spike/node_modules/@ndn/packet/lib/sig-info_browser.js
var EXTENSIONS = new ExtensionRegistry();
var EVD4 = new EvDecoder("SigInfo", [TT.ISigInfo, TT.DSigInfo]).add(TT.SigType, (t, { nni }) => t.type = nni, { required: true }).add(TT.KeyLocator, (t, { decoder }) => t.keyLocator = decoder.decode(KeyLocator)).add(TT.SigNonce, (t, { value }) => t.nonce = value).add(TT.SigTime, (t, { nni }) => t.time = nni).add(TT.SigSeqNum, (t, { nniBig }) => t.seqNum = nniBig).add(TT.ValidityPeriod, (t, { decoder }) => t.validity = decoder.decode(ValidityPeriod)).setUnknown(EXTENSIONS.decodeUnknown);
var SigInfo = class _SigInfo {
  static decodeFrom(decoder) {
    return EVD4.decode(new _SigInfo(), decoder);
  }
  /**
   * Construct from flexible arguments.
   *
   * Arguments can include, in any order:
   * - {@link SigInfo} to copy from
   * - number as SigType
   * - {@link KeyLocator}, or Name/URI/KeyDigest to construct KeyLocator
   * - {@link SigInfo.Nonce}`(v)`
   * - {@link SigInfo.Time}`(v)`
   * - {@link SigInfo.SeqNum}`(v)`
   * - {@link ValidityPeriod}
   */
  constructor(...args) {
    const klArgs = [];
    for (const arg of args) {
      if (typeof arg === "number") {
        this.type = arg;
      } else if (KeyLocator.isCtorArg(arg)) {
        klArgs.push(arg);
      } else if (arg instanceof _SigInfo) {
        Object.assign(this, arg);
        Extensible.cloneRecord(this, arg);
      } else if (arg instanceof ValidityPeriod) {
        this.validity = arg;
      } else if (arg[ctorAssign]) {
        arg[ctorAssign](this);
      } else {
        throw new Error("unknown SigInfo constructor argument");
      }
    }
    if (klArgs.length > 0) {
      this.keyLocator = new KeyLocator(...klArgs);
    }
  }
  type = SigType.Null;
  keyLocator;
  nonce;
  time;
  seqNum;
  validity;
  [Extensible.TAG] = EXTENSIONS;
  /**
   * Create an Encodable.
   * @param tt - Either `TT.ISigInfo` or `TT.DSigInfo`.
   */
  encodeAs(tt) {
    return {
      encodeTo: (encoder) => this.encodeTo(encoder, tt)
    };
  }
  encodeTo(encoder, tt) {
    encoder.prependTlv(tt, [TT.SigType, NNI(this.type)], this.keyLocator, [TT.SigNonce, Encoder.OmitEmpty, this.nonce], this.time !== void 0 && [TT.SigTime, NNI(this.time)], this.seqNum !== void 0 && [TT.SigSeqNum, NNI(this.seqNum)], this.validity, ...EXTENSIONS.encode(this));
  }
};
var ctorAssign = /* @__PURE__ */ Symbol("@ndn/packet#SigInfo.ctorAssign");
(function(SigInfo2) {
  function Nonce(v) {
    return {
      [ctorAssign](si) {
        si.nonce = v instanceof Uint8Array ? v : generateNonce(v);
      }
    };
  }
  SigInfo2.Nonce = Nonce;
  function generateNonce(size = 8) {
    invariant(size >= 1);
    return crypto.getRandomValues(new Uint8Array(size));
  }
  SigInfo2.generateNonce = generateNonce;
  function Time(v = Date.now()) {
    return {
      [ctorAssign](si) {
        si.time = v;
      }
    };
  }
  SigInfo2.Time = Time;
  function SeqNum(v) {
    return {
      [ctorAssign](si) {
        si.seqNum = v;
      }
    };
  }
  SigInfo2.SeqNum = SeqNum;
})(SigInfo || (SigInfo = {}));

// ../../../../../ndn-clojure/spike/node_modules/@ndn/packet/lib/security/signing_browser.js
var LLSign;
(function(LLSign2) {
  LLSign2.OP = /* @__PURE__ */ Symbol("@ndn/packet#LLSign.OP");
})(LLSign || (LLSign = {}));
var LLVerify;
(function(LLVerify2) {
  LLVerify2.OP = /* @__PURE__ */ Symbol("@ndn/packet#LLVerify.OP");
})(LLVerify || (LLVerify = {}));
var Signer;
(function(Signer2) {
  function putSigInfo(pkt, sigType, keyLocator) {
    pkt.sigInfo ??= new SigInfo();
    if (sigType !== void 0) {
      pkt.sigInfo.type = sigType;
    }
    if (keyLocator === false) {
      pkt.sigInfo.keyLocator = void 0;
    } else if (keyLocator !== void 0) {
      pkt.sigInfo.keyLocator = new KeyLocator(keyLocator);
    }
    return pkt.sigInfo;
  }
  Signer2.putSigInfo = putSigInfo;
  function onlyIfUnsigned(signer) {
    return {
      async sign(pkt) {
        if (!pkt.sigInfo || pkt.sigInfo.type === SigType.Null) {
          await signer.sign(pkt);
        }
      }
    };
  }
  Signer2.onlyIfUnsigned = onlyIfUnsigned;
})(Signer || (Signer = {}));
var Verifier;
(function(Verifier2) {
  function checkSigType(pkt, expectedSigType) {
    invariant(pkt.sigInfo?.type === expectedSigType, `packet does not have SigType ${expectedSigType}`);
  }
  Verifier2.checkSigType = checkSigType;
  function throwOnBadSig(ok) {
    invariant(ok, "bad signature value");
  }
  Verifier2.throwOnBadSig = throwOnBadSig;
})(Verifier || (Verifier = {}));
var nullSigValue = Promise.resolve(new Uint8Array());

// ../../../../../ndn-clojure/spike/node_modules/@ndn/packet/lib/interest_browser.js
var HOPLIMIT_MAX = 255;
var Fields = class {
  constructor(...args) {
    for (const arg of args) {
      if (Name.isNameLike(arg)) {
        this.name = Name.from(arg);
      } else if (arg instanceof FwHint) {
        this.fwHint = new FwHint(arg);
      } else if (arg instanceof Uint8Array) {
        this.appParameters = arg;
      } else if (arg instanceof Interest) {
        Object.assign(this, arg[FIELDS]);
      } else if (arg[ctorAssign2]) {
        arg[ctorAssign2](this);
      } else {
        throw new Error("unknown Interest constructor argument");
      }
    }
  }
  name = new Name();
  canBePrefix = false;
  mustBeFresh = false;
  fwHint;
  get nonce() {
    return this.nonce_;
  }
  set nonce(v) {
    this.nonce_ = v && constrain(v, "Nonce", 4294967295);
  }
  nonce_;
  get lifetime() {
    return this.lifetime_;
  }
  set lifetime(v) {
    this.lifetime_ = constrain(Math.trunc(v), "InterestLifetime");
  }
  lifetime_ = Interest.DefaultLifetime;
  get hopLimit() {
    return this.hopLimit_;
  }
  set hopLimit(v) {
    this.hopLimit_ = constrain(v, "HopLimit", HOPLIMIT_MAX);
  }
  hopLimit_ = HOPLIMIT_MAX;
  appParameters;
  sigInfo;
  sigValue = new Uint8Array();
  paramsPortion;
  signedPortion;
};
var EVD5 = new EvDecoder("Interest", TT.Interest).add(TT.Name, (t, { decoder }) => t.name = decoder.decode(Name), { required: true }).add(TT.CanBePrefix, (t) => t.canBePrefix = true).add(TT.MustBeFresh, (t) => t.mustBeFresh = true).add(TT.ForwardingHint, (t, { vd }) => t.fwHint = FwHint.decodeValue(vd)).add(TT.Nonce, (t, { value }) => t.nonce = NNI.decode(value, { len: 4 })).add(TT.InterestLifetime, (t, { nni }) => t.lifetime = nni).add(TT.HopLimit, (t, { value }) => t.hopLimit = NNI.decode(value, { len: 1 })).add(TT.AppParameters, (t, { value, tlv, after }) => {
  if (ParamsDigest.findIn(t.name, false) < 0) {
    throw new Error("ParamsDigest missing in parameterized Interest");
  }
  t.appParameters = value;
  invariant(tlv.buffer === after.buffer);
  t.paramsPortion = new Uint8Array(tlv.buffer, tlv.byteOffset, tlv.byteLength + after.byteLength);
}).add(TT.ISigInfo, (t, { decoder }) => t.sigInfo = decoder.decode(SigInfo)).add(TT.ISigValue, (t, { value, tlv }) => {
  if (!t.name.get(-1)?.is(ParamsDigest)) {
    throw new Error("ParamsDigest missing or out of place in signed Interest");
  }
  if (!t.paramsPortion) {
    throw new Error("AppParameters missing in signed Interest");
  }
  if (!t.sigInfo) {
    throw new Error("ISigInfo missing in signed Interest");
  }
  invariant(tlv.buffer === t.paramsPortion.buffer);
  t.sigValue = value;
  const signedPart0 = t.name.value.subarray(0, -t.name.get(-1).tlv.byteLength);
  const signedPart1 = new Uint8Array(tlv.buffer, t.paramsPortion.byteOffset, tlv.byteOffset - t.paramsPortion.byteOffset);
  t.signedPortion = new Uint8Array(signedPart0.byteLength + signedPart1.byteLength);
  t.signedPortion.set(signedPart0, 0);
  t.signedPortion.set(signedPart1, signedPart0.byteLength);
});
var Interest = class _Interest {
  /**
   * Construct from flexible arguments.
   *
   * Arguments can include, in any order:
   * - {@link Interest} to copy from
   * - {@link Name} or name URI
   * - {@link Interest.CanBePrefix}
   * - {@link Interest.MustBeFresh}
   * - {@link FwHint}
   * - {@link Interest.Nonce}`(v)`
   * - {@link Interest.Lifetime}`(v)`
   * - {@link Interest.HopLimit}`(v)`
   * - `Uint8Array` as AppParameters
   */
  constructor(...args) {
    this[FIELDS] = new Fields(...args);
  }
  [FIELDS];
  static decodeFrom(decoder) {
    const interest = new _Interest();
    EVD5.decode(interest[FIELDS], decoder);
    return interest;
  }
  encodeTo(encoder) {
    const { name, canBePrefix, mustBeFresh, fwHint, nonce, lifetime, hopLimit, appParameters } = this[FIELDS];
    if (name.length === 0) {
      throw new Error("invalid empty Interest name");
    }
    if (appParameters && ParamsDigest.findIn(name, false) < 0) {
      throw new Error("ParamsDigest missing");
    }
    encoder.prependTlv(TT.Interest, name, canBePrefix && [TT.CanBePrefix], mustBeFresh && [TT.MustBeFresh], fwHint, [TT.Nonce, NNI(nonce ?? _Interest.generateNonce(), { len: 4 })], lifetime !== _Interest.DefaultLifetime && [TT.InterestLifetime, NNI(lifetime)], hopLimit !== HOPLIMIT_MAX && [TT.HopLimit, NNI(hopLimit, { len: 1 })], ...this.encodeParamsPortion());
  }
  encodeParamsPortion() {
    const { appParameters, sigInfo, sigValue } = this[FIELDS];
    if (!appParameters) {
      return [];
    }
    const w = [[TT.AppParameters, appParameters]];
    if (sigInfo) {
      w.push(sigInfo.encodeAs(TT.ISigInfo), [TT.ISigValue, sigValue]);
    }
    return w;
  }
  appendParamsDigestPlaceholder() {
    const f = this[FIELDS];
    this.name = f.name.append(ParamsDigest.PLACEHOLDER);
    return f.name.length - 1;
  }
  async updateParamsDigest() {
    const f = this[FIELDS];
    let pdIndex = ParamsDigest.findIn(f.name);
    if (pdIndex < 0) {
      pdIndex = this.appendParamsDigestPlaceholder();
    }
    f.appParameters ??= new Uint8Array();
    f.paramsPortion = Encoder.encode(this.encodeParamsPortion());
    const d = await sha256(f.paramsPortion);
    f.name = f.name.replaceAt(pdIndex, ParamsDigest.create(d));
  }
  async validateParamsDigest(requireAppParameters = false) {
    const { appParameters, paramsPortion, name } = this[FIELDS];
    if (!appParameters) {
      if (requireAppParameters) {
        throw new Error("AppParameters is missing");
      }
      return;
    }
    if (!paramsPortion) {
      throw new Error("parameters portion is empty");
    }
    const pdComp = name.at(ParamsDigest.findIn(name, false));
    const d = await sha256(paramsPortion);
    if (!pdComp.equals(ParamsDigest.create(d))) {
      throw new Error("incorrect ParamsDigest");
    }
  }
  async [LLSign.OP](sign) {
    const f = this[FIELDS];
    let pdIndex = ParamsDigest.findIn(f.name);
    if (pdIndex < 0) {
      pdIndex = this.appendParamsDigestPlaceholder();
    } else if (pdIndex !== f.name.length - 1) {
      throw new Error("ParamsDigest out of place for signed Interest");
    }
    f.signedPortion = Encoder.encode([
      ...f.name.getPrefix(-1).comps,
      [TT.AppParameters, f.appParameters],
      f.sigInfo?.encodeAs(TT.ISigInfo)
    ]);
    this.sigValue = await sign(f.signedPortion);
    return this.updateParamsDigest();
  }
  async [LLVerify.OP](verify) {
    const { signedPortion, sigValue } = this[FIELDS];
    await this.validateParamsDigest();
    if (!signedPortion) {
      throw new Error("SignedPortion is missing");
    }
    await verify(signedPortion, sigValue);
  }
};
definePublicFields(Interest, {
  name: ["signedPortion"],
  canBePrefix: [],
  mustBeFresh: [],
  fwHint: [],
  nonce: [],
  lifetime: [],
  hopLimit: [],
  appParameters: ["paramsPortion", "signedPortion"],
  sigInfo: ["paramsPortion", "signedPortion"],
  sigValue: ["paramsPortion"]
});
var ctorAssign2 = /* @__PURE__ */ Symbol("@ndn/packet#Interest.ctorAssign");
var modifyFields = [
  "canBePrefix",
  "mustBeFresh",
  "fwHint",
  "lifetime",
  "hopLimit"
];
(function(Interest2) {
  function generateNonce() {
    return Math.trunc(Math.random() * 4294967296);
  }
  Interest2.generateNonce = generateNonce;
  Interest2.DefaultLifetime = 4e3;
  Interest2.CanBePrefix = {
    [ctorAssign2](f) {
      f.canBePrefix = true;
    }
  };
  Interest2.MustBeFresh = {
    [ctorAssign2](f) {
      f.mustBeFresh = true;
    }
  };
  function Nonce(v = generateNonce()) {
    return {
      [ctorAssign2](f) {
        f.nonce = v;
      }
    };
  }
  Interest2.Nonce = Nonce;
  function Lifetime(v) {
    return {
      [ctorAssign2](f) {
        f.lifetime = v;
      }
    };
  }
  Interest2.Lifetime = Lifetime;
  function HopLimit(v) {
    return {
      [ctorAssign2](f) {
        f.hopLimit = v;
      }
    };
  }
  Interest2.HopLimit = HopLimit;
  function makeModifyFunc(input = () => void 0) {
    if (typeof input === "function") {
      return input;
    }
    const patch = {};
    for (const key of modifyFields) {
      if (input[key] !== void 0) {
        patch[key] = input[key];
      }
    }
    return (interest) => {
      Object.assign(interest, patch);
    };
  }
  Interest2.makeModifyFunc = makeModifyFunc;
})(Interest || (Interest = {}));

// ../../../../../ndn-clojure/spike/node_modules/@ndn/packet/lib/data_browser.js
var Fields2 = class {
  constructor(...args) {
    let isFinalBlock = false;
    for (const arg of args) {
      if (Name.isNameLike(arg)) {
        this.name = Name.from(arg);
      } else if (arg instanceof Uint8Array) {
        this.content = arg;
      } else if (arg === Data.FinalBlock) {
        isFinalBlock = true;
      } else if (arg instanceof Data) {
        Object.assign(this, arg[FIELDS]);
      } else if (arg[ctorAssign3]) {
        arg[ctorAssign3](this);
      } else {
        throw new Error("unknown Data constructor argument");
      }
    }
    this.isFinalBlock = isFinalBlock;
  }
  name = new Name();
  get contentType() {
    return this.contentType_;
  }
  set contentType(v) {
    this.contentType_ = constrain(v, "ContentType");
  }
  contentType_ = 0;
  get freshnessPeriod() {
    return this.freshnessPeriod_;
  }
  set freshnessPeriod(v) {
    this.freshnessPeriod_ = constrain(Math.trunc(v), "FreshnessPeriod");
  }
  freshnessPeriod_ = 0;
  finalBlockId;
  /** Determine whether FinalBlockId equals the last name component. */
  get isFinalBlock() {
    return !!this.finalBlockId && this.name.length > 0 && this.finalBlockId.equals(this.name.get(-1));
  }
  /**
   * Setting to `false` deletes FinalBlockId.
   * Setting to `true` assigns FinalBlockId to be the last name component.
   *
   * @throws Error
   * Thrown if attempting to set `true` while the name is empty.
   */
  set isFinalBlock(v) {
    if (!v) {
      this.finalBlockId = void 0;
      return;
    }
    if (this.name.length === 0) {
      throw new Error("cannot set FinalBlockId when Name is empty");
    }
    this.finalBlockId = this.name.get(-1);
  }
  content = new Uint8Array();
  sigInfo = new SigInfo();
  sigValue = new Uint8Array();
  signedPortion;
  topTlv;
  topTlvDigest;
};
var EVD6 = new EvDecoder("Data", TT.Data).add(TT.Name, (t, { decoder }) => t.name = decoder.decode(Name), { required: true }).add(TT.MetaInfo, new EvDecoder("MetaInfo").add(TT.ContentType, (t, { nni }) => t.contentType = nni).add(TT.FreshnessPeriod, (t, { nni }) => t.freshnessPeriod = nni).add(TT.FinalBlock, (t, { vd }) => t.finalBlockId = vd.decode(Component))).add(TT.Content, (t, { value }) => t.content = value).add(TT.DSigInfo, (t, { decoder }) => t.sigInfo = decoder.decode(SigInfo), { required: true }).add(TT.DSigValue, (t, { value, before }) => {
  t.sigValue = value;
  t.signedPortion = before;
}, { required: true });
EVD6.beforeObservers.push((t, tlv) => t.topTlv = tlv.tlv);
var Data = class _Data {
  /**
   * Construct from flexible arguments.
   *
   * @remarks
   * Arguments can include, in any order unless otherwise specified:
   * - Data to copy from
   * - {@link Name} or name URI
   * - {@link Data.ContentType}`(v)`
   * - {@link Data.FreshnessPeriod}`(v)`
   * - {@link Data.FinalBlock} (must appear after Name)
   * - `Uint8Array` as Content
   */
  constructor(...args) {
    this[FIELDS] = new Fields2(...args);
  }
  [FIELDS];
  static decodeFrom(decoder) {
    const data = new _Data();
    EVD6.decode(data[FIELDS], decoder);
    return data;
  }
  encodeTo(encoder) {
    const f = this[FIELDS];
    if (f.topTlv) {
      encoder.encode(f.topTlv);
      return;
    }
    encoder.encode(Encoder.extract([
      TT.Data,
      Encoder.extract(this.encodeSignedPortion(), (output) => f.signedPortion = output),
      [TT.DSigValue, f.sigValue]
    ], (output) => f.topTlv = output));
  }
  encodeSignedPortion() {
    const { name, contentType, freshnessPeriod, finalBlockId, content, sigInfo } = this[FIELDS];
    return [
      name,
      [
        TT.MetaInfo,
        Encoder.OmitEmpty,
        contentType > 0 && [TT.ContentType, NNI(contentType)],
        freshnessPeriod > 0 && [TT.FreshnessPeriod, NNI(freshnessPeriod)],
        finalBlockId && [TT.FinalBlock, finalBlockId]
      ],
      content.length > 0 && [TT.Content, content],
      sigInfo.encodeAs(TT.DSigInfo)
    ];
  }
  /** Return the implicit digest if it's already computed. */
  getImplicitDigest() {
    return this[FIELDS].topTlvDigest;
  }
  /** Compute the implicit digest. */
  async computeImplicitDigest() {
    let digest = this.getImplicitDigest();
    if (!digest) {
      const f = this[FIELDS];
      if (!f.topTlv) {
        Encoder.encode(this);
      }
      digest = await sha256(f.topTlv);
      f.topTlvDigest = digest;
    }
    return digest;
  }
  /** Return the full name if the implicit digest is already computed. */
  getFullName() {
    const digest = this.getImplicitDigest();
    if (!digest) {
      return void 0;
    }
    return this[FIELDS].name.append(ImplicitDigest, digest);
  }
  /** Compute the full name (name plus implicit digest). */
  async computeFullName() {
    await this.computeImplicitDigest();
    return this.getFullName();
  }
  /**
   * Determine if this Data can satisfy an Interest.
   * @returns Promise that resolves with the result.
   */
  async canSatisfy(interest, { isCacheLookup = false } = {}) {
    if (isCacheLookup && interest.mustBeFresh && this.freshnessPeriod <= 0) {
      return false;
    }
    if (interest.canBePrefix ? interest.name.isPrefixOf(this.name) : interest.name.equals(this.name)) {
      return true;
    }
    if (interest.name.length === this.name.length + 1 && interest.name.get(-1).is(ImplicitDigest)) {
      const fullName = this.getFullName();
      if (!fullName) {
        return interest.name.equals(await this.computeFullName());
      }
      return interest.name.equals(fullName);
    }
    return false;
  }
  async [LLSign.OP](sign) {
    const signedPortion = Encoder.encode(this.encodeSignedPortion());
    this[FIELDS].signedPortion = signedPortion;
    this.sigValue = await sign(signedPortion);
  }
  async [LLVerify.OP](verify) {
    const { signedPortion, sigValue } = this[FIELDS];
    if (!sigValue) {
      throw new Error("SigValue is missing");
    }
    if (!signedPortion) {
      throw new Error("SignedPortion is missing");
    }
    await verify(signedPortion, sigValue);
  }
};
var clearingFields = ["topTlv", "topTlvDigest", "signedPortion"];
definePublicFields(Data, {
  name: clearingFields,
  contentType: clearingFields,
  freshnessPeriod: clearingFields,
  finalBlockId: clearingFields,
  isFinalBlock: clearingFields,
  content: clearingFields,
  sigInfo: clearingFields,
  sigValue: clearingFields.slice(0, 2)
});
var ctorAssign3 = /* @__PURE__ */ Symbol("@ndn/packet#Data.ctorAssign");
(function(Data2) {
  function ContentType(v) {
    return {
      [ctorAssign3](f) {
        return f.contentType = v;
      }
    };
  }
  Data2.ContentType = ContentType;
  function FreshnessPeriod(v) {
    return {
      [ctorAssign3](f) {
        return f.freshnessPeriod = v;
      }
    };
  }
  Data2.FreshnessPeriod = FreshnessPeriod;
  Data2.FinalBlock = /* @__PURE__ */ Symbol("@ndn/packet#Data.FinalBlock");
})(Data || (Data = {}));

// ../../../../../ndn-clojure/spike/node_modules/@ndn/packet/lib/nack_browser.js
var EVD7 = new EvDecoder("NackHeader", TT.Nack).add(TT.NackReason, (t, { nni }) => t.reason = nni);
var NackHeader = class _NackHeader {
  get reason() {
    return this.reason_;
  }
  set reason(v) {
    this.reason_ = constrain(v, "NackReason");
  }
  reason_ = 0;
  static decodeFrom(decoder) {
    return EVD7.decode(new _NackHeader(), decoder);
  }
  constructor(reason = 0) {
    this.reason = reason;
  }
  encodeTo(encoder) {
    encoder.prependTlv(TT.Nack, this.reason_ > 0 && [TT.NackReason, NNI(this.reason_)]);
  }
};
var Nack = class {
  interest;
  get reason() {
    return this.header.reason;
  }
  set reason(v) {
    this.header.reason = v;
  }
  header;
  constructor(interest, header = NackReason.NoRoute) {
    this.interest = interest;
    if (typeof header === "number") {
      this.header = new NackHeader(header);
    } else {
      this.header = header;
    }
  }
};

// ../../../../../ndn-clojure/spike/node_modules/streaming-iterables/dist/index.mjs
async function _consume(iterable) {
  for await (const _val of iterable) {
  }
}
function consume(iterable) {
  if (iterable[Symbol.asyncIterator]) {
    return _consume(iterable);
  }
  for (const _val of iterable) {
  }
}
async function* _filter(filterFunc, iterable) {
  for await (const data of iterable) {
    if (await filterFunc(data)) {
      yield data;
    }
  }
}
function filter(filterFunc, iterable) {
  if (iterable === void 0) {
    return (curriedIterable) => _filter(filterFunc, curriedIterable);
  }
  return _filter(filterFunc, iterable);
}
async function* flatten(iterable) {
  for await (const maybeItr of iterable) {
    if (maybeItr && typeof maybeItr !== "string" && (maybeItr[Symbol.iterator] || maybeItr[Symbol.asyncIterator])) {
      yield* flatten(maybeItr);
    } else {
      yield maybeItr;
    }
  }
}
async function* _map(func, iterable) {
  for await (const val of iterable) {
    yield await func(val);
  }
}
function map(func, iterable) {
  if (iterable === void 0) {
    return (curriedIterable) => _map(func, curriedIterable);
  }
  return _map(func, iterable);
}
function flatMap(func, iterable) {
  if (iterable === void 0) {
    return (curriedIterable) => flatMap(func, curriedIterable);
  }
  return filter((i) => i !== void 0 && i !== null, flatten(map(func, iterable)));
}
function pipeline(firstFn, ...fns) {
  let previousFn = firstFn();
  for (const func of fns) {
    previousFn = func(previousFn);
  }
  return previousFn;
}
async function _reduce(func, start, iterable) {
  let value = start;
  for await (const nextItem of iterable) {
    value = await func(value, nextItem);
  }
  return value;
}
function reduce(func, start, iterable) {
  if (start === void 0) {
    return (curriedStart, curriedIterable) => curriedIterable ? _reduce(func, curriedStart, curriedIterable) : reduce(func, curriedStart);
  }
  if (iterable === void 0) {
    return (curriedIterable) => reduce(func, start, curriedIterable);
  }
  return _reduce(func, start, iterable);
}
async function* _asyncTap(func, iterable) {
  for await (const val of iterable) {
    await func(val);
    yield val;
  }
}
function tap(func, iterable) {
  if (iterable === void 0) {
    return (curriedIterable) => _asyncTap(func, curriedIterable);
  }
  return _asyncTap(func, iterable);
}

// ../../../../../ndn-clojure/spike/node_modules/@ndn/fw/lib/face_browser.js
function duplexFromRxTx(rxtx) {
  return (iterable) => {
    const rxtxD = rxtx;
    if (typeof rxtxD.duplex === "function") {
      return rxtxD.duplex(iterable);
    }
    const rxtxS = rxtx;
    rxtxS.tx(iterable);
    return rxtxS.rx;
  };
}
function computeAnnouncement(name, announcement) {
  switch (typeof announcement) {
    case "number": {
      return name.getPrefix(announcement);
    }
    case "boolean": {
      return announcement ? name : void 0;
    }
  }
  return announcement;
}
var FaceImpl = class extends e {
  fw;
  rxtx;
  attributes;
  routes = new NameMultiSet();
  running = true;
  txQueue = pushable();
  constructor(fw, rxtx, attributes) {
    super();
    this.fw = fw;
    this.rxtx = rxtx;
    this.attributes = {
      local: false,
      advertiseFrom: true,
      routeCapture: true,
      ...rxtx.attributes,
      ...attributes
    };
    fw.dispatchTypedEvent("faceadd", new Forwarder.FaceEvent("faceadd", this));
    fw.faces.add(this);
    void pipeline(() => this.txLoop(), tap((pkt) => fw.dispatchPacketEvent("pkttx", this, pkt)), duplexFromRxTx(rxtx), tap((pkt) => fw.dispatchPacketEvent("pktrx", this, pkt)), this.rxLoop);
    rxtx.addEventListener?.("up", this.handleLowerUp);
    rxtx.addEventListener?.("down", this.handleLowerDown);
  }
  close() {
    if (!this.running) {
      return;
    }
    this.running = false;
    this.rxtx.removeEventListener?.("up", this.handleLowerUp);
    this.rxtx.removeEventListener?.("down", this.handleLowerDown);
    this.fw.faces.delete(this);
    for (const [name] of this.routes.multiplicities()) {
      this.fw.fib.delete(this, name.valueHex);
    }
    this.fw.readvertise.clearFace(this);
    this.txQueue.fail(new Error("close"));
    this.dispatchTypedEvent("close", new Event("close"));
    this.fw.dispatchTypedEvent("facerm", new Forwarder.FaceEvent("facerm", this));
  }
  toString() {
    return this.attributes.describe ?? "FwFace";
  }
  hasRoute(nameInput) {
    const name = Name.from(nameInput);
    return this.routes.count(name) > 0;
  }
  addRoute(nameInput, announcement = true) {
    const name = Name.from(nameInput);
    this.fw.dispatchTypedEvent("prefixadd", new Forwarder.PrefixEvent("prefixadd", this, name));
    if (this.routes.add(name) === 1) {
      this.fw.fib.insert(this, name.valueHex, this.attributes.routeCapture);
    }
    const ann = computeAnnouncement(name, announcement);
    if (ann) {
      this.addAnnouncement(ann);
    }
  }
  removeRoute(nameInput, announcement = true) {
    const name = Name.from(nameInput);
    const ann = computeAnnouncement(name, announcement);
    if (ann) {
      this.removeAnnouncement(ann);
    }
    if (this.routes.remove(name) === 0) {
      this.fw.fib.delete(this, name.valueHex);
    }
    this.fw.dispatchTypedEvent("prefixrm", new Forwarder.PrefixEvent("prefixrm", this, name));
  }
  addAnnouncement(announcement) {
    if (!this.attributes.advertiseFrom) {
      return;
    }
    this.fw.readvertise.addAnnouncement(this, announcement);
  }
  removeAnnouncement(announcement) {
    if (!this.attributes.advertiseFrom) {
      return;
    }
    this.fw.readvertise.removeAnnouncement(this, announcement);
  }
  /** Transmit a packet on the face. */
  send(pkt) {
    if (!this.running) {
      return;
    }
    this.txQueue.push(pkt);
  }
  handleLowerUp = () => {
    this.dispatchTypedEvent("up", new Event("up"));
  };
  handleLowerDown = () => {
    this.dispatchTypedEvent("down", new Event("down"));
  };
  rxLoop = async (input) => {
    for await (const pkt of filter(() => this.running, input)) {
      switch (true) {
        case pkt.l3 instanceof Interest: {
          this.fw[pkt.cancel ? "cancelInterest" : "processInterest"](this, pkt);
          break;
        }
        case pkt.l3 instanceof Data: {
          this.fw.processData(this, pkt);
          break;
        }
        case pkt.l3 instanceof Nack: {
          this.fw.processNack(this, pkt);
          break;
        }
      }
    }
    this.close();
  };
  txLoop() {
    return safeIter(this.txQueue);
  }
};

// ../../../../../ndn-clojure/spike/node_modules/@ndn/fw/lib/fib_browser.js
var FibEntry = class {
  nexthops = /* @__PURE__ */ new Map();
  // face=>capture
};
var Fib = class {
  table = /* @__PURE__ */ new Map();
  insert(face2, nameHex, capture) {
    const entry = getOrInsert(this.table, nameHex, () => new FibEntry());
    invariant(!entry.nexthops.has(face2));
    entry.nexthops.set(face2, capture);
  }
  delete(face2, nameHex) {
    const entry = this.table.get(nameHex);
    invariant(!!entry);
    entry.nexthops.delete(face2);
    if (entry.nexthops.size === 0) {
      this.table.delete(nameHex);
    }
  }
  lookup(name) {
    const result = /* @__PURE__ */ new Set();
    for (const entry of lpm(name, (prefixHex) => this.table.get(prefixHex))) {
      let capture = false;
      for (const [nh, c] of entry.nexthops) {
        result.add(nh);
        capture ||= c;
      }
      if (capture) {
        break;
      }
    }
    return result;
  }
};

// ../../../../../ndn-clojure/spike/node_modules/@ndn/fw/lib/pit_browser.js
var PitEntry = class {
  pit;
  key;
  /** Representative Interest. */
  interest;
  /** Outgoing numeric PIT token. */
  token;
  /** Downstream records. */
  dnRecords = /* @__PURE__ */ new Map();
  /** Last expiration time among downstream. */
  lastExpire = 0;
  /** Entry expiration timer; should match this.lastExpire. */
  expireTimer;
  constructor(pit, key, interest) {
    this.pit = pit;
    this.key = key;
    this.interest = new Interest(interest);
  }
  /** Record Interest from downstream. */
  receiveInterest(face2, { l3: interest, token }) {
    const now = performance.now();
    const expire = now + interest.lifetime;
    const nonce = interest.nonce ?? Interest.generateNonce();
    const dnR = getOrInsert(this.dnRecords, face2, () => ({ nRx: 0, expire: 0, nonce: 0, token: void 0 }));
    ++dnR.nRx;
    dnR.expire = expire;
    dnR.nonce = nonce;
    dnR.token = token;
    this.updateExpire(now);
  }
  /** Record Interest cancellation from downstream. */
  cancelInterest(face2) {
    const dnR = this.dnRecords.get(face2);
    if (!dnR) {
      return;
    }
    this.dnRecords.delete(face2);
    this.updateExpire();
    face2.send(new RejectInterest("cancel", this.interest, dnR.token));
  }
  /** Forward Interest to upstream. */
  forwardInterest(face2) {
    const lifetime = this.lastExpire - performance.now();
    if (lifetime <= 0) {
      return;
    }
    this.interest.lifetime = lifetime;
    face2.send(FwPacket.create(this.interest, this.token));
  }
  /** Determine which downstream faces should receive Data from upstream. */
  *returnData(up) {
    clearTimeout(this.expireTimer);
    this.pit.eraseEntry(this);
    const now = performance.now();
    for (const [dn, { expire, token }] of this.dnRecords) {
      if (expire > now && dn !== up) {
        yield { dn, token };
      }
    }
  }
  updateExpire(now = performance.now()) {
    let lastExpire = 0;
    for (const { expire } of this.dnRecords.values()) {
      lastExpire = Math.max(lastExpire, expire);
    }
    if (lastExpire <= now) {
      lastExpire = 0;
    }
    if (this.lastExpire === lastExpire) {
      return;
    }
    this.lastExpire = lastExpire;
    clearTimeout(this.expireTimer);
    if (this.lastExpire === 0) {
      this.expire();
    } else {
      this.pit.insertEntry(this);
      this.expireTimer = setTimeout(this.expire, this.lastExpire - now);
    }
  }
  expire = () => {
    this.pit.eraseEntry(this);
    for (const [face2, { token }] of this.dnRecords) {
      face2.send(new RejectInterest("expire", this.interest, token));
    }
  };
};
var Pit = class {
  dataNoTokenMatch;
  constructor(dataNoTokenMatch) {
    this.dataNoTokenMatch = dataNoTokenMatch;
  }
  byName = /* @__PURE__ */ new Map();
  byToken = /* @__PURE__ */ new Map();
  lastToken = 0;
  generateToken() {
    do {
      --this.lastToken;
      if (this.lastToken <= 0) {
        this.lastToken = 4294967295;
      }
    } while (this.byToken.has(this.lastToken));
    return this.lastToken;
  }
  insertEntry(entry) {
    this.byName.set(entry.key, entry);
    entry.token ??= this.generateToken();
    this.byToken.set(entry.token, entry);
  }
  eraseEntry(entry) {
    this.byName.delete(entry.key);
    this.byToken.delete(entry.token);
  }
  /**
   * Cancel timers and other I/O resources.
   * This instance should not be used after this operation.
   */
  close() {
    for (const entry of this.byName.values()) {
      clearTimeout(entry.expireTimer);
    }
  }
  lookup({ l3: interest }, canInsert = true) {
    const key = `${interest.name.valueHex} ${interest.canBePrefix ? "+" : "-"}${interest.mustBeFresh ? "+" : "-"}`;
    let entry = this.byName.get(key);
    if (!entry && canInsert) {
      entry = new PitEntry(this, key, interest);
    }
    return entry;
  }
  /**
   * Satisfy pending Interests with incoming Data.
   * @returns `true` if Data satisfies one or more pending Interests;
   *          `false` if Data is unsolicited.
   */
  async satisfy(face2, { l3: data, token }) {
    const nSentData = await pipeline(() => this.findPotentialMatches(data, token), filter(({ interest }) => data.canSatisfy(interest)), flatMap((entry) => entry.returnData(face2)), tap(({ dn, token: dnToken }) => dn.send(FwPacket.create(data, dnToken))), reduce((count) => count + 1, 0));
    return nSentData > 0;
  }
  *findPotentialMatches(data, token) {
    if (typeof token === "number") {
      const entry = this.byToken.get(token);
      if (entry) {
        yield entry;
      }
      return;
    }
    if (!this.dataNoTokenMatch) {
      return;
    }
    let keySuffixes = [" ++", " +-", " -+", " --"];
    for (let prefix2 = data.name; prefix2.length > 0; prefix2 = prefix2.getPrefix(-1)) {
      const prefixHex = prefix2.valueHex;
      for (const keySuffix of keySuffixes) {
        const entry = this.byName.get(prefixHex + keySuffix);
        if (entry) {
          yield entry;
        }
      }
      keySuffixes = [" ++", " +-"];
    }
  }
};

// ../../../../../ndn-clojure/spike/node_modules/@ndn/fw/lib/readvertise_browser.js
var import_filter = __toESM(require_filter(), 1);
var import_retry = __toESM(require_retry2(), 1);
var filter2 = __importDefault(import_filter.default).default;
var retry = __importDefault(import_retry.default).default;
var Readvertise = class {
  fw;
  constructor(fw) {
    this.fw = fw;
  }
  destinations = /* @__PURE__ */ new Set();
  /**
   * Prefix announcements arranged by name.
   *
   * NameMap key is the announced name.
   * Map key is a reference to the FwFace announcing the name.
   * Map value is an array of announcements made by the FwFace.
   * Array contains application supplied announcement objects or `undefined` for plain names.
   * Neither the Map nor the Array may be empty.
   *
   * More than one FwFaces can announce the same name simultaneously.
   * An FwFace can announce the same name more than once.
   * This stack of containers is to deduplicate these announcements.
   *
   * A name is being announced if at least one FwFace announces the name at least once.
   */
  byName = new NameMap();
  /**
   * Prefix announcements arranged by FwFace.
   *
   * Outer key is the FwFace.
   * Inner key is the announced name in hex.
   * Inner key is the announced name.
   *
   * This is for deleting all announcements from a FwFace.
   */
  byFace = /* @__PURE__ */ new Map();
  addAnnouncement(face2, ann) {
    const [name, pa] = splitAnnouncement(ann);
    const nameFaces = getOrInsert(this.byName, name, () => /* @__PURE__ */ new Map());
    const isNewName = nameFaces.size === 0;
    const nameFaceAnns = getOrInsert(nameFaces, face2, () => []);
    if (nameFaceAnns.length === 0) {
      const faceNames = getOrInsert(this.byFace, face2, () => /* @__PURE__ */ new Map());
      faceNames.set(name.valueHex, name);
    }
    nameFaceAnns.push(pa);
    if (!isNewName) {
      return;
    }
    this.fw.dispatchTypedEvent("annadd", new Forwarder.AnnouncementEvent("annadd", name));
    for (const dest of this.destinations) {
      dest.advertise(name);
    }
  }
  removeAnnouncement(face2, ann) {
    const [name, pa] = splitAnnouncement(ann);
    this.removeAnnouncementImpl(face2, name, (nameFaceAnns) => {
      const i = Math.max(nameFaceAnns.indexOf(pa), 0);
      nameFaceAnns.splice(i, 1);
    });
  }
  removeAnnouncementImpl(face2, name, delPa) {
    const nameFaces = this.byName.get(name);
    const nameFaceAnns = nameFaces?.get(face2);
    if (!nameFaceAnns?.length) {
      return;
    }
    delPa(nameFaceAnns);
    if (nameFaceAnns.length > 0) {
      return;
    }
    const faceNames = this.byFace.get(face2);
    faceNames.delete(name.valueHex);
    if (faceNames.size === 0) {
      this.byFace.delete(face2);
    }
    nameFaces.delete(face2);
    if (nameFaces.size > 0) {
      return;
    }
    this.byName.delete(name);
    this.fw.dispatchTypedEvent("annrm", new Forwarder.AnnouncementEvent("annrm", name));
    for (const dest of this.destinations) {
      dest.withdraw(name);
    }
  }
  clearFace(face2) {
    const faceNames = this.byFace.get(face2);
    if (!faceNames) {
      return;
    }
    for (const name of faceNames.values()) {
      this.removeAnnouncementImpl(face2, name, (nameFaceAnns) => nameFaceAnns.splice(0));
    }
    invariant(!this.byFace.has(face2));
  }
  *listAnnouncementObjs(name) {
    const nameFaces = this.byName.get(name);
    if (!nameFaces) {
      return;
    }
    for (const nameFaceAnns of nameFaces.values()) {
      yield* filter2(nameFaceAnns, (ann) => !!ann);
    }
  }
  /**
   * Cancel timers and other I/O resources.
   * This instance should not be used after this operation.
   */
  close() {
    for (const dest of this.destinations) {
      dest.disable();
    }
  }
};
var ReadvertiseDestination = class _ReadvertiseDestination {
  retryOptions;
  readvertise;
  table = new NameMap();
  queue = pushable();
  closed = false;
  constructor(retryOptions = {
    forever: true,
    minTimeout: 5e3,
    maxTimeout: 6e4,
    randomize: true
  }) {
    this.retryOptions = retryOptions;
  }
  /** Enable and attach to a forwarder. */
  enable(fw) {
    this.readvertise = fw.readvertise;
    this.readvertise.destinations.add(this);
    for (const [name] of this.readvertise.byName) {
      this.advertise(name);
    }
    void this.process();
  }
  /**
   * Disable and detach from forwarder.
   *
   * @remarks
   * Once detached, this instance is no longer usable.
   */
  disable() {
    this.readvertise?.destinations.delete(this);
    this.readvertise = void 0;
    for (const [name, record] of this.table) {
      this.queue.push(name);
      record.status = _ReadvertiseDestination.Status.WITHDRAWING;
    }
    this.queue.stop();
    this.closed = true;
  }
  /** Set a prefix to be advertised. */
  advertise(name) {
    let record = this.table.get(name);
    if (!record) {
      record = {
        status: _ReadvertiseDestination.Status.ADVERTISING,
        state: this.makeState(name)
      };
      this.table.set(name, record);
    }
    record.status = _ReadvertiseDestination.Status.ADVERTISING;
    this.restart(name, record);
  }
  /** Set a prefix to be withdrawn. */
  withdraw(name) {
    const record = this.table.get(name);
    if (!record) {
      return;
    }
    record.status = _ReadvertiseDestination.Status.WITHDRAWING;
    this.restart(name, record);
  }
  restart(name, record) {
    record.retry?.stop();
    record.retry = retry.operation(this.retryOptions);
    record.retry.attempt(() => {
      if (this.closed) {
        record.retry.stop();
      } else {
        this.queue.push(name);
      }
    });
  }
  async process() {
    for await (const name of this.queue) {
      const record = this.table.get(name);
      if (!record) {
        continue;
      }
      const { status, retry: retry3, state } = record;
      switch (status) {
        case _ReadvertiseDestination.Status.ADVERTISING: {
          try {
            await this.doAdvertise(name, state);
            if (record.status === _ReadvertiseDestination.Status.ADVERTISING) {
              record.status = _ReadvertiseDestination.Status.ADVERTISED;
              retry3.stop();
            }
          } catch (err) {
            retry3.retry(err);
          }
          break;
        }
        case _ReadvertiseDestination.Status.WITHDRAWING: {
          try {
            await this.doWithdraw(name, state);
            if (record.status === _ReadvertiseDestination.Status.WITHDRAWING) {
              record.status = _ReadvertiseDestination.Status.WITHDRAWN;
              retry3.stop();
              this.table.delete(name);
            }
          } catch (err) {
            retry3.retry(err);
          }
          break;
        }
      }
    }
  }
  /**
   * Create per-prefix state.
   *
   * @remarks
   * Must override if State type parameter is changed from the default.
   */
  makeState(name) {
    void name;
    return {};
  }
  /**
   * Retrieve application supplied prefix announcement objects.
   *
   * @remarks
   * This is only available during {@link makeState} and {@link doAdvertise}.
   */
  listAnnouncementObjs(name) {
    return this.readvertise.listAnnouncementObjs(name);
  }
};
(function(ReadvertiseDestination2) {
  let Status;
  (function(Status2) {
    Status2[Status2["ADVERTISING"] = 0] = "ADVERTISING";
    Status2[Status2["ADVERTISED"] = 1] = "ADVERTISED";
    Status2[Status2["WITHDRAWING"] = 2] = "WITHDRAWING";
    Status2[Status2["WITHDRAWN"] = 3] = "WITHDRAWN";
  })(Status = ReadvertiseDestination2.Status || (ReadvertiseDestination2.Status = {}));
})(ReadvertiseDestination || (ReadvertiseDestination = {}));
function splitAnnouncement(ann) {
  if (Name.isNameLike(ann)) {
    return [Name.from(ann), void 0];
  }
  return [ann.announced, ann];
}

// ../../../../../ndn-clojure/spike/node_modules/@ndn/fw/lib/forwarder_browser.js
var Forwarder;
(function(Forwarder2) {
  Forwarder2.DefaultOptions = {
    dataNoTokenMatch: true
  };
  function create(options) {
    return new ForwarderImpl({ ...Forwarder2.DefaultOptions, ...options });
  }
  Forwarder2.create = create;
  let defaultInstance;
  function getDefault() {
    defaultInstance ??= create();
    return defaultInstance;
  }
  Forwarder2.getDefault = getDefault;
  function replaceDefault(fw) {
    defaultInstance = fw;
  }
  Forwarder2.replaceDefault = replaceDefault;
  function deleteDefault() {
    defaultInstance?.close();
    defaultInstance = void 0;
  }
  Forwarder2.deleteDefault = deleteDefault;
  class FaceEvent extends Event {
    face;
    constructor(type, face2) {
      super(type);
      this.face = face2;
    }
  }
  Forwarder2.FaceEvent = FaceEvent;
  class PrefixEvent extends Event {
    face;
    prefix;
    constructor(type, face2, prefix2) {
      super(type);
      this.face = face2;
      this.prefix = prefix2;
    }
  }
  Forwarder2.PrefixEvent = PrefixEvent;
  class AnnouncementEvent extends Event {
    name;
    constructor(type, name) {
      super(type);
      this.name = name;
    }
  }
  Forwarder2.AnnouncementEvent = AnnouncementEvent;
  class PacketEvent extends Event {
    face;
    packet;
    constructor(type, face2, packet) {
      super(type);
      this.face = face2;
      this.packet = packet;
    }
  }
  Forwarder2.PacketEvent = PacketEvent;
})(Forwarder || (Forwarder = {}));
var ForwarderImpl = class extends e {
  opts;
  nodeNames = [];
  faces = /* @__PURE__ */ new Set();
  fib = new Fib();
  pit;
  readvertise = new Readvertise(this);
  maybeHaveEventListener = trackEventListener(this);
  constructor(opts) {
    super();
    this.opts = opts;
    this.pit = new Pit(opts.dataNoTokenMatch);
  }
  addFace(face2, attributes = {}) {
    return new FaceImpl(this, face2, attributes);
  }
  pickInterestForwardingName(interest) {
    const fhName = interest.fwHint?.delegations[0];
    if (fhName && this.nodeNames.every((nodeName) => !fhName.isPrefixOf(nodeName))) {
      return fhName;
    }
    return interest.name;
  }
  /** Process incoming Interest. */
  processInterest(face2, pkt) {
    const pi = this.pit.lookup(pkt);
    pi.receiveInterest(face2, pkt);
    const fwName = this.pickInterestForwardingName(pkt.l3);
    for (const nh of this.fib.lookup(fwName)) {
      if (nh !== face2) {
        pi.forwardInterest(nh);
      }
    }
  }
  /** Process incoming cancel Interest request. */
  cancelInterest(face2, pkt) {
    const pi = this.pit.lookup(pkt, false);
    pi?.cancelInterest(face2);
  }
  /** Process incoming Data. */
  processData(face2, pkt) {
    void this.pit.satisfy(face2, pkt);
  }
  /** Process incoming Nack. */
  processNack(face2, nack) {
    void face2;
    void nack;
  }
  close() {
    this.pit.close();
    this.readvertise.close();
    for (const face2 of this.faces) {
      face2.close();
    }
  }
  dispatchPacketEvent(type, face2, pkt) {
    if (this.maybeHaveEventListener[type]) {
      this.dispatchTypedEvent(type, new Forwarder.PacketEvent(type, face2, pkt));
    }
  }
};

// ../../../../../ndn-clojure/spike/node_modules/@ndn/lp/lib/an_browser.js
var TT2 = {
  LpPacket: 100,
  LpPayload: 80,
  LpSeqNum: 81,
  FragIndex: 82,
  FragCount: 83,
  PitToken: 98,
  Nack: TT.Nack,
  NackReason: TT.NackReason,
  CongestionMark: 832
};

// ../../../../../ndn-clojure/spike/node_modules/@ndn/lp/lib/packet_browser.js
function isCritical2(tt) {
  return !(tt >= 800 && tt <= 959 && tt % 4 === 0);
}
var EVD8 = new EvDecoder("LpPacket", TT2.LpPacket).add(TT2.LpSeqNum, (t, { nniBig }) => t.fragSeqNum = nniBig).add(TT2.FragIndex, (t, { nni }) => t.fragIndex = nni).add(TT2.FragCount, (t, { nni }) => t.fragCount = nni).add(TT2.PitToken, (t, { value }) => t.pitToken = value).add(TT2.Nack, (t, { decoder }) => t.nack = decoder.decode(NackHeader)).add(TT2.CongestionMark, (t, { nni }) => t.congestionMark = nni).add(TT2.LpPayload, (t, { value }) => t.payload = value).setIsCritical(isCritical2);
var LpPacket = class _LpPacket {
  static decodeFrom(decoder) {
    return EVD8.decode(new _LpPacket(), decoder);
  }
  fragSeqNum;
  fragIndex = 0;
  fragCount = 1;
  /**
   * L3 payload.
   *
   * @remarks
   * This field may contain either a whole L3 packet or fragment of one.
   * This is also known as *fragment* in other libraries.
   */
  payload;
  /**
   * Extract L3 fields only.
   *
   * @remarks
   * They may be copied to another LpPacket via `Object.assign()`.
   */
  get l3() {
    const t = {};
    for (const k of ["pitToken", "nack", "congestionMark"]) {
      t[k] = this[k];
    }
    return t;
  }
  /**
   * Prepend LpPacket to encoder.
   *
   * @throws Error
   * Thrown if fragmentation headers violate invariants:
   * - `.fragIndex >= .fragCount`
   * - `.fragSeqNum` is unset but `.fragCount > 1`
   */
  encodeTo(encoder) {
    encoder.prependTlv(TT2.LpPacket, ...this.encodeFragHeaders(), ...this.encodeL3Headers(), [TT2.LpPayload, Encoder.OmitEmpty, this.payload]);
  }
  encodeFragHeaders() {
    invariant(this.fragIndex < this.fragCount);
    if (this.fragSeqNum === void 0) {
      invariant(this.fragCount === 1);
      return [];
    }
    return [
      [TT2.LpSeqNum, NNI(this.fragSeqNum, { len: 8 })],
      this.fragIndex > 0 && [TT2.FragIndex, NNI(this.fragIndex)],
      this.fragCount > 1 && [TT2.FragCount, NNI(this.fragCount)]
    ];
  }
  /**
   * Determine whether any L3 header is present.
   * @see {@link LpL3}
   */
  hasL3Headers() {
    const { congestionMark = 0 } = this;
    return !!this.pitToken || !!this.nack || congestionMark > 0;
  }
  /**
   * Encode L3 headers.
   * @see {@link LpL3}
   */
  encodeL3Headers() {
    const { congestionMark = 0 } = this;
    return [
      [TT2.PitToken, Encoder.OmitEmpty, this.pitToken],
      this.nack,
      congestionMark > 0 && [TT2.CongestionMark, NNI(congestionMark)]
    ];
  }
};

// ../../../../../ndn-clojure/spike/node_modules/@ndn/lp/lib/fragmenter_browser.js
var SeqNumGen = class {
  current = BigInt(Math.trunc(Math.random() * 4294967296)) << 32n | BigInt(Math.trunc(Math.random() * 4294967296));
  next() {
    this.current = BigInt.asUintN(64, this.current + 1n);
    return this.current;
  }
};
var OVERHEAD = 0 + 1 + 3 + // LpPacket TL
1 + 1 + 8 + // LpSeqNum
1 + 1 + 2 + // FragIndex
1 + 1 + 2 + // FragCount
1 + 3 + // LpPayload TL
0;
var Fragmenter = class {
  seqNumGen = new SeqNumGen();
  /**
   * Fragment a packet.
   * @param full - LpPacket contains full L3 packet and LpHeaders.
   * @param mtu - Transport MTU.
   * @returns LpPacket fragments, or empty array if fragmentation fails.
   */
  fragment(full, mtu) {
    const fragmentRoom = mtu - OVERHEAD;
    const sizeofL3Headers = Encoder.encode(full.encodeL3Headers()).length;
    const sizeofPayload = full.payload?.byteLength ?? 0;
    const sizeofFirstFragment = Math.min(sizeofPayload, fragmentRoom - sizeofL3Headers);
    if (sizeofFirstFragment === sizeofPayload) {
      return [full];
    }
    if (sizeofFirstFragment <= 0) {
      return [];
    }
    const fragments = [];
    const first = new LpPacket();
    Object.assign(first, full.l3);
    first.fragSeqNum = this.seqNumGen.next();
    first.payload = full.payload.subarray(0, sizeofFirstFragment);
    fragments.push(first);
    for (let offset = sizeofFirstFragment; offset < sizeofPayload; offset += fragmentRoom) {
      const fragment = new LpPacket();
      fragment.fragSeqNum = this.seqNumGen.next();
      fragment.fragIndex = fragments.length;
      fragment.payload = full.payload.subarray(offset, offset + fragmentRoom);
      fragments.push(fragment);
    }
    for (const fragment of fragments) {
      fragment.fragCount = fragments.length;
    }
    return fragments;
  }
};

// ../../../../../ndn-clojure/spike/node_modules/@ndn/lp/lib/reassembler_browser.js
var PartialPacket = class {
  seqNumBase;
  constructor(seqNumBase) {
    this.seqNumBase = seqNumBase;
  }
  buffer = [];
  accepted = 0;
  payloadLength = 0;
  accept(fragment) {
    if (this.accepted === 0) {
      this.buffer.length = fragment.fragCount;
      this.acceptOne(fragment);
      return void 0;
    }
    if (fragment.fragCount !== this.buffer.length) {
      return false;
    }
    if (this.buffer[fragment.fragIndex]) {
      return void 0;
    }
    this.acceptOne(fragment);
    if (this.accepted === this.buffer.length) {
      return this.reassemble();
    }
    return void 0;
  }
  acceptOne(fragment) {
    this.buffer[fragment.fragIndex] = fragment;
    ++this.accepted;
    this.payloadLength += fragment.payload?.length ?? 0;
  }
  reassemble() {
    const full = Object.assign(new LpPacket(), this.buffer[0].l3);
    const parts = [];
    for (const fragment of this.buffer) {
      const part = fragment.payload;
      if (part) {
        parts.push(part);
      }
    }
    full.payload = concatBuffers(parts, this.payloadLength);
    return full;
  }
};
var Reassembler = class {
  capacity;
  constructor(capacity) {
    this.capacity = capacity;
  }
  partials = /* @__PURE__ */ new Map();
  /**
   * Process a fragment.
   * @returns Fully reassembled packet, or undefined if packet is not yet complete.
   */
  accept(fragment) {
    if (fragment.fragCount === 1) {
      return fragment;
    }
    if (fragment.fragSeqNum === void 0 || fragment.fragIndex >= fragment.fragCount) {
      return void 0;
    }
    const seqNumBase = BigInt.asUintN(64, fragment.fragSeqNum - BigInt(fragment.fragIndex));
    const partial = this.getPartial(seqNumBase);
    const result = partial.accept(fragment);
    if (result) {
      return result;
    }
    if (result !== false) {
      this.putPartial(partial);
    }
    return void 0;
  }
  getPartial(seqNumBase) {
    const partial = this.partials.get(seqNumBase);
    if (partial) {
      this.partials.delete(seqNumBase);
      return partial;
    }
    return new PartialPacket(seqNumBase);
  }
  putPartial(partial) {
    this.partials.set(partial.seqNumBase, partial);
    evict(this.capacity, this.partials);
  }
};

// ../../../../../ndn-clojure/spike/node_modules/@ndn/lp/lib/service_browser.js
var import_it_keepalive = __toESM(require_it_keepalive(), 1);
var itKeepAlive = __importDefault(import_it_keepalive.default).default;
var IDLE = Encoder.encode(new LpPacket());
var LpService = class _LpService {
  transport;
  constructor({ keepAlive = 6e4, mtu = Infinity, reassemblerCapacity = 16 }, transport) {
    this.transport = transport;
    if (Number.isFinite(keepAlive) && keepAlive > 0) {
      this.keepAlive = Math.ceil(keepAlive);
    }
    this.mtu = mtu;
    this.reassembler = new Reassembler(reassemblerCapacity);
  }
  keepAlive;
  mtu;
  fragmenter = new Fragmenter();
  reassembler;
  rx = (iterable) => flatMapOnce((tlv) => this.decode(tlv), iterable);
  *decode(dtlv) {
    const { type, decoder, tlv } = dtlv;
    try {
      if (type !== TT2.LpPacket) {
        return yield this.decodeL3(dtlv);
      }
      const fragment = decoder.decode(LpPacket);
      const lpp = this.reassembler.accept(fragment);
      if (!lpp?.payload) {
        return;
      }
      const pkt = this.decodeL3(new Decoder(lpp.payload).read());
      if (lpp.nack) {
        invariant(pkt.l3 instanceof Interest, "Nack can only appear on Interest");
        pkt.l3 = new Nack(pkt.l3, lpp.nack);
      }
      pkt.token = lpp.pitToken;
      pkt.congestionMark = lpp.congestionMark;
      yield pkt;
    } catch (err) {
      yield new _LpService.RxError(err, tlv);
    }
  }
  decodeL3({ type, decoder }) {
    switch (type) {
      case TT.Interest: {
        return { l3: decoder.decode(Interest) };
      }
      case TT.Data: {
        return { l3: decoder.decode(Data) };
      }
      default: {
        throw new Error(`unrecognized TLV-TYPE ${printTT(type)} as L3Pkt`);
      }
    }
  }
  tx = (iterable) => flatMapOnce((pkt) => this.encode(pkt), this.keepAlive ? itKeepAlive(() => false, { timeout: this.keepAlive })(iterable) : iterable);
  *encode(pkt) {
    if (pkt === false) {
      yield IDLE;
      return;
    }
    const mtu = Math.min(this.mtu, this.transport.mtu);
    const { l3 } = pkt;
    const lpp = new LpPacket();
    lpp.pitToken = pkt.token;
    lpp.congestionMark = pkt.congestionMark;
    try {
      if (l3 instanceof Nack) {
        lpp.nack = l3.header;
        lpp.payload = Encoder.encode(l3.interest);
      } else {
        lpp.payload = Encoder.encode(l3);
      }
    } catch (err) {
      return yield new _LpService.TxError(err, l3);
    }
    if (!lpp.hasL3Headers() && lpp.payload.length <= mtu) {
      yield lpp.payload;
    } else if (Number.isFinite(mtu)) {
      yield* this.fragmenter.fragment(lpp, mtu).map((fragment) => Encoder.encode(fragment, mtu));
    } else {
      yield Encoder.encode(lpp);
    }
  }
};
(function(LpService2) {
  class RxError extends Error {
    packet;
    constructor(inner, packet) {
      super(`${inner.message} ${toHex(packet)}`);
      this.packet = packet;
    }
  }
  LpService2.RxError = RxError;
  class TxError extends Error {
    packet;
    constructor(inner, packet) {
      super(`${inner.message} ${packet instanceof Nack ? packet.interest.name : packet.name}`);
      this.packet = packet;
    }
  }
  LpService2.TxError = TxError;
})(LpService || (LpService = {}));

// ../../../../../ndn-clojure/spike/node_modules/get-iterator/dist/src/index.js
function getIterator(obj) {
  if (obj != null) {
    if (typeof obj[Symbol.iterator] === "function") {
      return obj[Symbol.iterator]();
    }
    if (typeof obj[Symbol.asyncIterator] === "function") {
      return obj[Symbol.asyncIterator]();
    }
    if (typeof obj.next === "function") {
      return obj;
    }
  }
  throw new Error("argument is not an iterator or iterable");
}

// ../../../../../ndn-clojure/spike/node_modules/abortable-iterator/dist/src/abort-error.js
var AbortError = class extends Error {
  type;
  code;
  constructor(message, code, name) {
    super(message ?? "The operation was aborted");
    this.type = "aborted";
    this.code = code ?? "ABORT_ERR";
    this.name = name ?? "AbortError";
  }
};

// ../../../../../ndn-clojure/spike/node_modules/abortable-iterator/dist/src/index.js
function abortableSource(source, signal, options) {
  const opts = options ?? {};
  const iterator = getIterator(source);
  async function* abortable() {
    let nextAbortHandler;
    const abortHandler = () => {
      if (nextAbortHandler != null)
        nextAbortHandler();
    };
    signal.addEventListener("abort", abortHandler);
    while (true) {
      let result;
      try {
        if (signal.aborted) {
          const { abortMessage, abortCode, abortName } = opts;
          throw new AbortError(abortMessage, abortCode, abortName);
        }
        const abort = new Promise((resolve, reject) => {
          nextAbortHandler = () => {
            const { abortMessage, abortCode, abortName } = opts;
            reject(new AbortError(abortMessage, abortCode, abortName));
          };
        });
        result = await Promise.race([abort, iterator.next()]);
        nextAbortHandler = null;
      } catch (err) {
        signal.removeEventListener("abort", abortHandler);
        const isKnownAborter = err.type === "aborted" && signal.aborted;
        if (isKnownAborter && opts.onAbort != null) {
          opts.onAbort(source);
        }
        if (typeof iterator.return === "function") {
          try {
            const p = iterator.return();
            if (p instanceof Promise) {
              p.catch((err2) => {
                if (opts.onReturnError != null) {
                  opts.onReturnError(err2);
                }
              });
            }
          } catch (err2) {
            if (opts.onReturnError != null) {
              opts.onReturnError(err2);
            }
          }
        }
        if (isKnownAborter && opts.returnOnAbort === true) {
          return;
        }
        throw err;
      }
      if (result.done === true) {
        break;
      }
      yield result.value;
    }
    signal.removeEventListener("abort", abortHandler);
  }
  return abortable();
}

// ../../../../../ndn-clojure/spike/node_modules/@ndn/l3face/lib/l3face_browser.js
var import_retry2 = __toESM(require_retry2(), 1);

// ../../../../../ndn-clojure/spike/node_modules/@ndn/l3face/lib/transport_browser.js
var DEFAULT_MTU = 1200;
var Transport = class _Transport {
  attributes;
  /**
   * Constructor.
   * @param attributes - Attributes of the transport.
   */
  constructor(attributes) {
    this.attributes = attributes;
  }
  /**
   * Return the transport MTU.
   *
   * @remarks
   * The transport should be able to send TLV structure of up to this size.
   * If not overridden, return a conservative number.
   *
   * Note that this does not restrict incoming packet size.
   */
  get mtu() {
    return DEFAULT_MTU;
  }
  /* eslint-disable tsdoc/syntax -- tsdoc-missing-reference */
  /**
   * Reopen the transport after it has failed.
   * @returns The same transport or a new transport after it has been reconnected.
   *
   * @throws {@link \@ndn/l3face!Transport.ReopenNotSupportedError}
   * Thrown to indicate the transport does not support reopening.
   */
  /* eslint-enable tsdoc/syntax */
  // @link needs to be qualified with package name, otherwise TypeDoc will fail to resolve link
  // when this method is inherited into subclass without being overridden or without own TSDoc.
  reopen() {
    return Promise.reject(new _Transport.ReopenNotSupportedError());
  }
  toString() {
    return this.attributes.describe ?? this.constructor.name;
  }
};
(function(Transport2) {
  class ReopenNotSupportedError extends Error {
    constructor() {
      super("reopen not supported");
    }
  }
  Transport2.ReopenNotSupportedError = ReopenNotSupportedError;
})(Transport || (Transport = {}));

// ../../../../../ndn-clojure/spike/node_modules/@ndn/l3face/lib/l3face_browser.js
var retry2 = __importDefault(import_retry2.default).default;
var L3Face = class _L3Face extends e {
  transport;
  /**
   * Constructor.
   * @param transport - Initial transport. It may be replaced through reopen mechanism.
   * @param attributes - Additional attributes.
   * L3Face attributes consist of transport attributes overridden by these attributes.
   * @param lpOptions - NDNLPv2 service options.
   */
  constructor(transport, attributes = {}, lpOptions = {}) {
    super();
    this.transport = transport;
    this.attributes = {
      describe: `L3Face(${transport})`,
      advertiseFrom: false,
      ...transport.attributes,
      ...attributes
    };
    this.lp = new LpService(lpOptions, transport);
    this.rx = this.makeRx();
  }
  /**
   * Attributes of a network layer face.
   *
   * @remarks
   * When L3Face is added to a logical forwarder, this is copied to {@link FwFace.attributes}.
   */
  attributes;
  lp;
  rx;
  wireTokenPrefix = Math.trunc(Math.random() * 65536);
  /**
   * Obtain face UP/DOWN state.
   * @remarks
   * Caller can get notifications about state transitions via state/up/down/close events.
   */
  get state() {
    return this.state_;
  }
  set state(newState) {
    if (newState === this.state_) {
      return;
    }
    const evt = new _L3Face.StateEvent("state", newState, this.state_);
    this.state_ = newState;
    this.dispatchTypedEvent("state", evt);
    switch (newState) {
      case _L3Face.State.UP: {
        this.dispatchTypedEvent("up", new Event("up"));
        break;
      }
      case _L3Face.State.DOWN: {
        const err = this.lastError instanceof Error ? this.lastError : new Error(`${this.lastError ?? "unknown error"}`);
        this.dispatchTypedEvent("down", new CustomEvent("down", { detail: err }));
        this.lastError = void 0;
        break;
      }
      case _L3Face.State.CLOSED: {
        this.dispatchTypedEvent("close", new Event("close"));
        break;
      }
    }
  }
  state_ = _L3Face.State.UP;
  lastError;
  rxSources = pushable();
  reopenRetry;
  async *makeRx() {
    for await (const source of this.rxSources) {
      try {
        yield* this.rxTransform(source);
        this.lastError = new Error("RX ending");
        this.state = _L3Face.State.DOWN;
      } catch (err) {
        if (!(err instanceof AbortError)) {
          this.lastError = err;
          this.state = _L3Face.State.DOWN;
        }
      }
    }
  }
  async *rxTransform(transportRx) {
    yield* pipeline(() => transportRx, this.lp.rx, filter((pkt) => {
      if (pkt instanceof LpService.RxError) {
        this.dispatchTypedEvent("rxerror", new CustomEvent("rxerror", { detail: pkt }));
        return false;
      }
      return true;
    }), map(({ l3, token: wireToken, congestionMark }) => {
      let internalToken;
      if (l3 instanceof Interest) {
        internalToken = wireToken;
      } else if (wireToken?.length === 6) {
        const dv = asDataView(wireToken);
        if (dv.getUint16(0) === this.wireTokenPrefix) {
          internalToken = dv.getUint32(2);
        }
      }
      return FwPacket.create(l3, internalToken, congestionMark);
    }));
  }
  txTransform(fwTx) {
    return pipeline(() => fwTx, filter((pkt) => FwPacket.isEncodable(pkt)), map(({ l3, token: internalToken, congestionMark }) => {
      let wireToken;
      if (typeof internalToken === "number") {
        wireToken = new Uint8Array(6);
        const dv = asDataView(wireToken);
        dv.setUint16(0, this.wireTokenPrefix);
        dv.setUint32(2, internalToken);
      } else if (internalToken instanceof Uint8Array) {
        wireToken = internalToken;
      }
      return { l3, token: wireToken, congestionMark };
    }), this.lp.tx, filter((value) => {
      if (value instanceof LpService.TxError) {
        this.dispatchTypedEvent("txerror", new CustomEvent("txerror", { detail: value }));
        return false;
      }
      return true;
    }));
  }
  tx = async (iterable) => {
    const txSourceIterator = this.txTransform(iterable)[Symbol.asyncIterator]();
    const txSourceIterable = {
      [Symbol.asyncIterator]: () => ({
        next: () => txSourceIterator.next(),
        async [Symbol.asyncDispose]() {
        }
      })
    };
    while (this.state !== _L3Face.State.CLOSED) {
      if (this.state === _L3Face.State.DOWN) {
        this.reopenTransport();
      }
      const abort = new AbortController();
      this.addEventListener("state", () => abort.abort(), { once: true, signal: abort.signal });
      try {
        const txSource = abortableSource(txSourceIterable, abort.signal);
        if (this.state === _L3Face.State.UP) {
          this.rxSources.push(abortableSource(this.transport.rx, abort.signal));
          await this.transport.tx(txSource);
        } else {
          await consume(txSource);
        }
        this.state = _L3Face.State.CLOSED;
      } catch (err) {
        if (!(err instanceof AbortError)) {
          this.lastError = err;
          this.state = _L3Face.State.DOWN;
        }
      } finally {
        abort.abort();
      }
    }
    this.reopenRetry?.stop();
    this.rxSources.stop();
  };
  reopenTransport() {
    this.reopenRetry?.stop();
    this.reopenRetry = retry2.operation({
      forever: true,
      minTimeout: 100,
      maxTimeout: 6e4,
      randomize: true
    });
    this.reopenRetry.attempt(async () => {
      try {
        this.transport = await this.transport.reopen();
      } catch (err) {
        if (!(err instanceof Transport.ReopenNotSupportedError)) {
          this.reopenRetry.retry(err);
        }
        return;
      }
      if (this.state === _L3Face.State.CLOSED) {
        void this.transport.tx((async function* () {
        })());
        return;
      }
      this.reopenRetry.stop();
      this.state = _L3Face.State.UP;
    });
  }
};
(function(L3Face2) {
  let State;
  (function(State2) {
    State2[State2["UP"] = 0] = "UP";
    State2[State2["DOWN"] = 1] = "DOWN";
    State2[State2["CLOSED"] = 2] = "CLOSED";
  })(State = L3Face2.State || (L3Face2.State = {}));
  class StateEvent extends Event {
    state;
    prev;
    constructor(type, state, prev) {
      super(type);
      this.state = state;
      this.prev = prev;
    }
  }
  L3Face2.StateEvent = StateEvent;
  function makeCreateFace(createTransport) {
    return (async ({ fw = Forwarder.getDefault(), addRoutes, l3, lp, callback }, ...args) => {
      const created = await createTransport(...args);
      const makeFace = (transport) => {
        const l3face = new L3Face2(transport, { advertiseFrom: false, ...l3 }, lp);
        const fwFace = fw.addFace(l3face);
        processAddRoutes(fwFace, addRoutes);
        callback?.(transport, l3face, fwFace);
        return fwFace;
      };
      return Array.isArray(created) ? created.map(makeFace) : makeFace(created);
    });
  }
  L3Face2.makeCreateFace = makeCreateFace;
  function processAddRoutes(fwFace, addRoutes = ["/"]) {
    for (const routeName of addRoutes) {
      fwFace.addRoute(routeName);
    }
  }
  L3Face2.processAddRoutes = processAddRoutes;
})(L3Face || (L3Face = {}));

// ../../../../../ndn-clojure/spike/node_modules/@ndn/l3face/lib/rxtx-iterable_browser.js
async function* rxFromPacketIterable(iterable) {
  for await (const pkt of safeIter(iterable)) {
    const decoder = new Decoder(pkt);
    let tlv;
    try {
      tlv = decoder.read();
    } catch {
      continue;
    }
    yield tlv;
  }
}

// ../../../../../ndn-clojure/spike/node_modules/p-timeout/index.js
var TimeoutError = class _TimeoutError extends Error {
  name = "TimeoutError";
  constructor(message, options) {
    super(message, options);
    Error.captureStackTrace?.(this, _TimeoutError);
  }
};
var getAbortedReason = (signal) => signal.reason ?? new DOMException("This operation was aborted.", "AbortError");
function pTimeout(promise, options) {
  const {
    milliseconds,
    fallback,
    message,
    customTimers = { setTimeout, clearTimeout },
    signal
  } = options;
  let timer;
  let abortHandler;
  const wrappedPromise = new Promise((resolve, reject) => {
    if (typeof milliseconds !== "number" || Math.sign(milliseconds) !== 1) {
      throw new TypeError(`Expected \`milliseconds\` to be a positive number, got \`${milliseconds}\``);
    }
    if (signal?.aborted) {
      reject(getAbortedReason(signal));
      promise.then(resolve, reject);
      return;
    }
    if (signal) {
      abortHandler = () => {
        reject(getAbortedReason(signal));
      };
      signal.addEventListener("abort", abortHandler, { once: true });
    }
    promise.then(resolve, reject);
    if (milliseconds === Number.POSITIVE_INFINITY) {
      return;
    }
    const timeoutError = new TimeoutError();
    timer = customTimers.setTimeout.call(void 0, () => {
      if (fallback) {
        try {
          resolve(fallback());
        } catch (error) {
          reject(error);
        }
        return;
      }
      if (typeof promise.cancel === "function") {
        promise.cancel();
      }
      if (message === false) {
        resolve();
      } else if (message instanceof Error) {
        reject(message);
      } else {
        timeoutError.message = message ?? `Promise timed out after ${milliseconds} milliseconds`;
        reject(timeoutError);
      }
    }, milliseconds);
  });
  const cancelablePromise = wrappedPromise.finally(() => {
    cancelablePromise.clear();
    if (abortHandler && signal) {
      signal.removeEventListener("abort", abortHandler);
    }
  });
  cancelablePromise.clear = () => {
    customTimers.clearTimeout.call(void 0, timer);
    timer = void 0;
  };
  return cancelablePromise;
}

// ../../../../../ndn-clojure/spike/node_modules/p-event/index.js
var normalizeEmitter = (emitter) => {
  const addListener = emitter.addEventListener || emitter.on || emitter.addListener;
  const removeListener = emitter.removeEventListener || emitter.off || emitter.removeListener;
  if (!addListener || !removeListener) {
    throw new TypeError("Emitter is not compatible");
  }
  return {
    addListener: addListener.bind(emitter),
    removeListener: removeListener.bind(emitter)
  };
};
function pEventMultiple(emitter, event, options) {
  let cancel;
  const returnValue = new Promise((resolve, reject) => {
    options = {
      rejectionEvents: ["error"],
      multiArgs: false,
      rejectionMultiArgs: false,
      resolveImmediately: false,
      ...options
    };
    if (!(options.count >= 0 && (options.count === Number.POSITIVE_INFINITY || Number.isInteger(options.count)))) {
      throw new TypeError("The `count` option should be at least 0 or more");
    }
    options.signal?.throwIfAborted();
    const events = [event].flat();
    const items = [];
    const { addListener, removeListener } = normalizeEmitter(emitter);
    const onItem = async (...arguments_) => {
      const value = options.multiArgs ? arguments_ : arguments_[0];
      if (options.filter) {
        try {
          if (!await options.filter(value)) {
            return;
          }
        } catch (error) {
          cancel();
          reject(error);
          return;
        }
      }
      items.push(value);
      if (options.count === items.length) {
        cancel();
        resolve(items);
      }
    };
    const rejectHandler = (...arguments_) => {
      cancel();
      reject(options.rejectionMultiArgs ? arguments_ : arguments_[0]);
    };
    cancel = () => {
      for (const event2 of events) {
        removeListener(event2, onItem);
      }
      for (const rejectionEvent of options.rejectionEvents) {
        if (!events.includes(rejectionEvent)) {
          removeListener(rejectionEvent, rejectHandler);
        }
      }
    };
    for (const event2 of events) {
      addListener(event2, onItem);
    }
    for (const rejectionEvent of options.rejectionEvents) {
      if (!events.includes(rejectionEvent)) {
        addListener(rejectionEvent, rejectHandler);
      }
    }
    if (options.signal) {
      options.signal.addEventListener("abort", () => {
        rejectHandler(options.signal.reason);
      }, { once: true });
    }
    if (options.resolveImmediately) {
      resolve(items);
    }
  });
  returnValue.cancel = cancel;
  if (typeof options.timeout === "number") {
    const timeout = pTimeout(returnValue, { milliseconds: options.timeout });
    timeout.cancel = () => {
      cancel();
      timeout.clear();
    };
    return timeout;
  }
  return returnValue;
}
function pEvent(emitter, event, options) {
  if (typeof options === "function") {
    options = { filter: options };
  }
  options = {
    ...options,
    count: 1,
    resolveImmediately: false
  };
  const arrayPromise = pEventMultiple(emitter, event, options);
  const promise = arrayPromise.then((array) => array[0]);
  promise.cancel = arrayPromise.cancel;
  return promise;
}

// ../../../../../ndn-clojure/spike/node_modules/@ndn/ws-transport/lib/ws-transport_browser.js
var import_event_iterator2 = __toESM(require_dom(), 1);

// ../../../../../ndn-clojure/spike/node_modules/@ndn/ws-transport/lib/ws_browser.js
function makeWebSocket(uri) {
  return new WebSocket(uri, []);
}
function changeBinaryType(sock) {
  sock.binaryType = "arraybuffer";
}
function extractMessage(evt) {
  return new Uint8Array(evt.data);
}

// ../../../../../ndn-clojure/spike/node_modules/@ndn/ws-transport/lib/ws-transport_browser.js
var EventIterator2 = __importDefault(import_event_iterator2.default).default;
var WsTransport = class _WsTransport extends Transport {
  sock;
  opts;
  /**
   * Create a transport by connecting to WebSocket server or from existing WebSocket instance.
   * @param uri - Server URI or existing WebSocket instance.
   * @see {@link WsTransport.createFace}
   */
  static async connect(uri, opts = {}) {
    const sock = typeof uri === "string" ? makeWebSocket(uri) : uri;
    if (sock.readyState !== sock.OPEN) {
      try {
        await pEvent(sock, "open", { timeout: opts.connectTimeout ?? 1e4 });
      } catch (err) {
        sock.addEventListener("error", () => void 0);
        sock.close();
        throw err;
      }
    }
    return new _WsTransport(sock, opts);
  }
  constructor(sock, opts) {
    super({ describe: `WebSocket(${sock.url})` });
    this.sock = sock;
    this.opts = opts;
    changeBinaryType(sock);
    this.rx = rxFromPacketIterable(new EventIterator2(({ push, stop }) => {
      const handleMessage = (evt) => {
        push(extractMessage(evt));
      };
      sock.addEventListener("message", handleMessage);
      sock.addEventListener("close", stop);
      return () => {
        sock.removeEventListener("message", handleMessage);
        sock.removeEventListener("close", stop);
      };
    }));
    this.highWaterMark = opts.highWaterMark ?? 1024 * 1024;
    this.lowWaterMark = opts.lowWaterMark ?? 16 * 1024;
  }
  /**
   * Report MTU as Infinity.
   * @see {@link https://stackoverflow.com/a/20658569}
   */
  get mtu() {
    return Infinity;
  }
  rx;
  highWaterMark;
  lowWaterMark;
  async tx(iterable) {
    try {
      for await (const pkt of iterable) {
        if (this.sock.readyState !== this.sock.OPEN) {
          throw new Error(`unexpected WebSocket.readyState ${this.sock.readyState}`);
        }
        this.sock.send(asBufferSource(pkt));
        if (this.sock.bufferedAmount > this.highWaterMark) {
          await this.waitForTxBuffer();
        }
      }
    } finally {
      this.close();
    }
  }
  waitForTxBuffer() {
    return new Promise((resolve) => {
      const timer = setInterval(() => {
        if (this.sock.bufferedAmount <= this.lowWaterMark || this.sock.readyState !== this.sock.OPEN) {
          clearInterval(timer);
          resolve();
        }
      }, 100);
    });
  }
  close() {
    this.sock.close();
  }
  /** Reopen the transport by connecting again with the same options. */
  reopen() {
    return _WsTransport.connect(this.sock.url, this.opts);
  }
};
(function(WsTransport2) {
  WsTransport2.createFace = L3Face.makeCreateFace(WsTransport2.connect);
})(WsTransport || (WsTransport = {}));

// ../../../../../ndn-clojure/spike/node_modules/@ndn/endpoint/lib/common_browser.js
var commonKeys = [
  "fw",
  "describe",
  "signal"
];
function exactOptions(opts, keys) {
  return Object.fromEntries(Object.entries(opts).filter(([key]) => commonKeys.includes(key) || keys.includes(key)));
}

// ../../../../../ndn-clojure/spike/node_modules/@ndn/endpoint/lib/retx_browser.js
function makeRetxGenerator(policy) {
  if (!policy) {
    return () => [];
  }
  if (typeof policy === "function") {
    return policy;
  }
  if (typeof policy === "number") {
    policy = { limit: policy };
  }
  return function* (interestLifetime) {
    const { limit = 0, interval = interestLifetime * 0.5, randomize = 0.1, backoff = 1, max = interestLifetime * 0.9 } = policy;
    const jitter = randomJitter(randomize);
    let nextInterval = interval;
    for (let i = 0; i < limit; ++i) {
      yield nextInterval * jitter();
      nextInterval = Math.min(nextInterval * backoff, max);
    }
  };
}

// ../../../../../ndn-clojure/spike/node_modules/@ndn/endpoint/lib/consumer_browser.js
var ConsumerOptions;
(function(ConsumerOptions2) {
  function exact(opts = {}) {
    return exactOptions(opts, ["modifyInterest", "retx", "verifier"]);
  }
  ConsumerOptions2.exact = exact;
})(ConsumerOptions || (ConsumerOptions = {}));
function makeConsumer(interest, { fw = Forwarder.getDefault(), describe = `consume(${interest.name})`, signal, modifyInterest, retx, verifier: verifier2 }) {
  Interest.makeModifyFunc(modifyInterest)(interest);
  let txTime = 0;
  let rtt;
  let nRetx = -1;
  const retxGen = makeRetxGenerator(retx)(interest.lifetime)[Symbol.iterator]();
  const promise = new Promise((resolve, reject) => {
    const rx = pushable();
    let timer;
    const cancelRetx = () => {
      clearTimeout(timer);
      timer = void 0;
    };
    const sendInterest = () => {
      cancelRetx();
      const { value, done } = retxGen.next();
      if (!done) {
        timer = setTimeout(sendInterest, value);
      }
      rx.push(FwPacket.create(interest));
      txTime = performance.now();
      ++nRetx;
    };
    const onAbort = () => {
      cancelRetx();
      rx.push(new CancelInterest(interest));
    };
    signal?.addEventListener("abort", onAbort);
    fw.addFace({
      rx,
      async tx(iterable) {
        for await (const pkt of iterable) {
          if (pkt.l3 instanceof Data) {
            rtt = performance.now() - txTime;
            try {
              await verifier2?.verify(pkt.l3);
            } catch (err) {
              reject(new Error(`Data verify failed: ${err} @${describe}`));
              break;
            }
            resolve(pkt.l3);
            break;
          }
          if (pkt.reject && !timer) {
            reject(new Error(`Interest rejected: ${pkt.reject} @${describe}`));
            break;
          }
        }
        cancelRetx();
        signal?.removeEventListener("abort", onAbort);
        rx.stop();
      }
    }, {
      describe,
      local: true
    });
    sendInterest();
  });
  return Object.defineProperties(promise, {
    interest: { value: interest },
    nRetx: { get() {
      return nRetx;
    } },
    rtt: { get() {
      return rtt;
    } }
  });
}
function consume2(interest, opts = {}) {
  return makeConsumer(interest instanceof Interest ? interest : new Interest(interest), opts);
}

// src/main.js
var WS_URL = "ws://127.0.0.1:29697";
var HEAD_NAME = "/dclj/n/dku/demo/v1";
var KEY = ":k200000";
var KEY_HASH = 324764137;
var KEY_P = 2541869768;
var $status = document.querySelector("#status");
var $log = document.querySelector("#log");
var $runs = document.querySelector("#runs");
var $run = document.querySelector("#run");
var $ws = document.querySelector("#ws-url");
$ws.textContent = WS_URL;
var face = null;
var verifier = null;
function log(line) {
  const stamp = (/* @__PURE__ */ new Date()).toISOString().slice(11, 23);
  $log.textContent += `[${stamp}] ${line}
`;
  $log.scrollTop = $log.scrollHeight;
}
function setStatus(text, state) {
  $status.textContent = text;
  $status.dataset.state = state;
}
var td = new TextDecoder();
var te = new TextEncoder();
function hex(bytes) {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}
async function sha2562(bytes) {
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
  return (bytes[off] << 24 | bytes[off + 1] << 16 | bytes[off + 2] << 8 | bytes[off + 3]) >>> 0;
}
function readU32(bytes, off) {
  return [beU32(bytes, off), off + 4];
}
function readTlv(bytes, off) {
  let i = off;
  const b0 = bytes[i++];
  let type;
  if (b0 < 253) {
    type = b0;
  } else if (b0 === 253) {
    type = bytes[i] << 8 | bytes[i + 1];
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
    len = bytes[i] << 8 | bytes[i + 1];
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
function minBE(n) {
  const out = [];
  do {
    out.unshift(n & 255);
    n = Math.floor(n / 256);
  } while (n > 0);
  return Uint8Array.from(out);
}
function pctEncode(bytes) {
  return Array.from(bytes, (b) => `%${b.toString(16).padStart(2, "0")}`).join("");
}
function typedComponent(type, valueBytes) {
  return Component.from(`${type}=${pctEncode(valueBytes)}`);
}
function nameFromStr(uri) {
  const parts = [];
  for (const raw of uri.split("/")) {
    if (!raw) continue;
    if (raw.startsWith("%")) {
      const hexes = raw.slice(1).match(/[0-9a-fA-F]{2}/g) || [];
      const type = parseInt(hexes[0], 16);
      parts.push(typedComponent(type, Uint8Array.from(hexes.slice(1).map((h) => parseInt(h, 16)))));
    } else if (/^seg=\d+$/.test(raw)) {
      parts.push(typedComponent(50, minBE(parseInt(raw.slice(4), 10))));
    } else {
      parts.push(raw);
    }
  }
  return new Name(parts);
}
function nameCompsFromTlv(nameValue) {
  const out = [];
  for (const t of tlvParse(nameValue)) {
    if (t.type === 8) out.push(td.decode(t.value));
    else out.push(typedComponent(t.type, t.value));
  }
  return out;
}
var counters = { interests: 0, bytes: 0, perStage: [] };
async function fetchName(name, label, opts = {}) {
  const interest = opts.canBePrefix ? new Interest(name, Interest.CanBePrefix) : new Interest(name);
  const t0 = performance.now();
  counters.interests++;
  log(`>I ${label} ${interest.name}`);
  const data = await consume2(interest, { retx: 1, verifier, signal: opts.signal });
  const wireLen = Encoder.encode(data).length;
  counters.bytes += wireLen;
  const ms = performance.now() - t0;
  counters.perStage.push({ label, ms, bytes: wireLen });
  log(`<D ${label} ${data.name} (${data.content.length} B content, ${ms.toFixed(1)} ms)`);
  return data;
}
async function edVerify(webKey, input, sig) {
  const ok = await crypto.subtle.verify({ name: "Ed25519" }, webKey, sig, input);
  if (!ok) throw new Error("Ed25519 signature mismatch");
}
async function establishTrust(head) {
  const kl = head.sigInfo?.keyLocator?.name;
  if (!kl) throw new Error("head has no KeyLocator");
  const certInterest = new Interest(new Name(kl).append("self"), Interest.CanBePrefix);
  counters.interests++;
  log(`>I cert ${certInterest.name}`);
  const cert = await consume2(certInterest, { retx: 1 });
  counters.bytes += Encoder.encode(cert).length;
  log(`<D cert ${cert.name} (${cert.content.length} bytes)`);
  if (cert.contentType !== 2) throw new Error(`cert ContentType ${cert.contentType} is not KEY(2)`);
  const webKey = await crypto.subtle.importKey(
    "spki",
    cert.content,
    { name: "Ed25519" },
    false,
    ["verify"]
  );
  await cert[LLVerify.OP]((input, sig) => edVerify(webKey, input, sig));
  log("cert self-signature ok");
  const keyName = new Name(kl);
  verifier = {
    verify: async (pkt) => {
      const si = pkt.sigInfo;
      if (!si) return;
      if (si.type === 0) {
        await pkt[LLVerify.OP](async (input, sig) => {
          if (!bytesEq(await sha2562(input), sig)) throw new Error("DigestSha256 mismatch");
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
    }
  };
  log(`trust established: KeyLocator must be ${keyName}`);
}
function parseNcdef(v) {
  let ncid = 0;
  let prefix2 = [];
  let suffixType = 0;
  for (const t of tlvParse(v)) {
    if (t.type === 277) ncid = beNum(t.value);
    if (t.type === 290) {
      const inner = readTlv(t.value, 0);
      if (inner.type === 7) prefix2 = nameCompsFromTlv(inner.value);
      for (const s of tlvParse(t.value)) {
        if (s.type === 291) suffixType = beNum(s.value);
      }
    }
  }
  return [ncid, { prefix: prefix2, suffixType }];
}
function parseGroup(v) {
  let ncid = 0;
  let startSeg = 0;
  let subtreeDigest = null;
  const ptrs = [];
  for (const t of tlvParse(v)) {
    if (t.type === 283) {
      for (const g of tlvParse(t.value)) {
        if (g.type === 277) ncid = beNum(g.value);
        else if (g.type === 306) startSeg = beNum(g.value);
        else if (g.type === 275) subtreeDigest = g.value;
      }
    } else if (t.type === 279) {
      for (const p of tlvParse(t.value)) {
        if (p.type === 282) {
          const h = readTlv(p.value, 0);
          if (h.type === 1) ptrs.push({ hash: h.value });
        }
      }
    } else if (t.type === 280) {
      for (const blk of tlvParse(t.value)) {
        if (blk.type !== 281) continue;
        let hash = null;
        let size = null;
        let segId = null;
        for (const b of tlvParse(blk.value)) {
          if (b.type === 320) size = beNum(b.value);
          else if (b.type === 321) segId = beNum(b.value);
          else if (b.type === 282) {
            const h = readTlv(b.value, 0);
            if (h.type === 1) hash = h.value;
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
  if (outer.type !== 257) throw new Error(`manifest is not a Node (0x${outer.type.toString(16)})`);
  const ncdefs = /* @__PURE__ */ new Map();
  const groups = [];
  for (const t of tlvParse(outer.value)) {
    if (t.type === 272) {
      for (const nd of tlvParse(t.value)) {
        if (nd.type === 276) {
          const [ncid, def] = parseNcdef(nd.value);
          ncdefs.set(ncid, def);
        }
      }
    } else if (t.type === 273) {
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
  async function process2(data, inherited) {
    const m = parseManifest(data.content);
    const ncdefs = new Map([...inherited, ...m.ncdefs]);
    for (const g of m.groups) {
      if (!subtreeDigest && g.subtreeDigest) subtreeDigest = g.subtreeDigest;
      for (let i = 0; i < g.ptrs.length; i++) {
        const name = childName(ncdefs, g, i);
        const child = await fetchName(name, `flic ${hex(g.ptrs[i].hash).slice(0, 8)}`);
        const wire = Encoder.encode(child);
        if (!bytesEq(await sha2562(wire), g.ptrs[i].hash)) {
          throw new Error(`FLIC child digest mismatch: ${hex(g.ptrs[i].hash).slice(0, 8)}`);
        }
        if (g.ncid === 2) await process2(child, ncdefs);
        else chunks.push(child.content);
      }
    }
  }
  const rootWire = Encoder.encode(rootData);
  if (!bytesEq(await sha2562(rootWire), rootDigestHex)) {
    throw new Error("FLIC root ImplicitDigest mismatch");
  }
  await process2(rootData, /* @__PURE__ */ new Map());
  const payload = concat(chunks);
  if (!bytesEq(await sha2562(payload), subtreeDigest)) {
    throw new Error("FLIC payload does not match the root SubtreeDigest");
  }
  return { payload, subtreeDigest };
}
function parseEntries(payload) {
  const entries = [];
  for (const t of tlvParse(payload)) {
    if (t.type !== 352) continue;
    const v = t.value;
    entries.push({
      lo: beU32(v, 0),
      hi: beU32(v, 4),
      hash: hex(v.slice(8, 40)),
      size: beU32(v, 40)
    });
  }
  return entries;
}
function findEntry(entries, p) {
  let lo = 0;
  let hi = entries.length;
  while (lo < hi) {
    const mid = lo + hi >> 1;
    const e2 = entries[mid];
    if (p < e2.lo) hi = mid;
    else if (p > e2.hi) lo = mid + 1;
    else return e2;
  }
  return null;
}
function parseInlineScalar(bytes, off) {
  const tag = bytes[off];
  let o = off + 1;
  if (tag === 0) return { tag, value: null, next: o };
  if (tag === 1) return { tag, value: true, next: o };
  if (tag === 2) return { tag, value: false, next: o };
  if (tag === 3) {
    let n = 0n;
    for (let i = 0; i < 8; i++) n = n << 8n | BigInt(bytes[o + i]);
    if (bytes[o] & 128) n -= 1n << 64n;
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
      hi: beU32(content, off + 40)
    });
    off += 44;
  }
  function decodeSubtree(bytes) {
    const tag2 = bytes[0];
    if (tag2 === 48) {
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
    if (tag2 === 49) {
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
    if (tag2 === 50) {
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
function rootChildHash(body) {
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
    for (let b = 0; b < 32; b++) if (bitmap & 1 << b) slots.push(b);
    const hashes = /* @__PURE__ */ new Map();
    for (let i = 0; i < cnt; i++) {
      const kind = body[o++];
      if (kind === 0) {
        hashes.set(slots[i], body.slice(o, o + 32));
        o += 32;
      } else {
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
async function readOnce(runNo2, mode) {
  const t0 = performance.now();
  counters.interests = 0;
  counters.bytes = 0;
  counters.perStage = [];
  log(`--- run ${runNo2} (${mode}) ---`);
  const head = await fetchName(new Name(HEAD_NAME), "head");
  await establishTrust(head);
  await verifier.verify(head);
  log("head Ed25519 signature ok");
  if (head.contentType !== 1025) throw new Error(`head ContentType ${head.contentType}`);
  const tlvs = tlvParse(head.content);
  const root = hex(tlvField(tlvs, 339));
  const idxRoot = tlvField(tlvs, 340);
  const nEntries = beNum(tlvField(tlvs, 341));
  const cut = tlvField(tlvs, 343)[0];
  const merge = tlvField(tlvs, 344)[0];
  const nKeys = beNum(tlvField(tlvs, 347));
  const rootNameStr = td.decode(tlvField(tlvs, 350));
  log(`head: ${nKeys} keys, ${nEntries} index entries, cut ${cut}, merge ${merge}`);
  log(`root ${root.slice(0, 12)}\u2026, index root name ${rootNameStr}`);
  const rootName = nameFromStr(rootNameStr);
  const rootData = await fetchName(rootName, "flic root");
  const { payload } = await walkFlic(rootName, rootData, idxRoot);
  const entries = parseEntries(payload);
  log(`index: ${payload.length} bytes, ${entries.length} entries`);
  if (entries.length !== nEntries) throw new Error("index entry count mismatch");
  const entry = findEntry(entries, KEY_P);
  log(
    `${KEY} p(br)=${KEY_P.toString(16)} -> entry lo=${entry.lo.toString(16)} hi=${entry.hi.toString(16)} page ${entry.hash.slice(0, 12)}\u2026 (${entry.size} B)`
  );
  const page = await fetchName(new Name(`/dclj/b/${entry.hash}`), "page");
  if (!bytesEq(await sha2562(page.content), hexToBytes(entry.hash))) {
    throw new Error("page digest mismatch");
  }
  const value = decodePage(page.content, "k200000");
  log(`page decoded: ${KEY} -> ${value} (page has ${page.content.length} bytes)`);
  if (value !== 2e5) throw new Error(`page does not contain ${KEY} -> 200000`);
  const rootBlk = await fetchName(new Name(`/dclj/b/${root}`), "root");
  const n1h = rootChildHash(rootBlk.content);
  const idx1 = KEY_HASH & 31;
  const n1 = await fetchName(new Name(`/dclj/b/${hex(n1h)}`), "n1");
  const n2h = nodeChildHash(n1.content, idx1);
  if (!n2h) throw new Error("n1 has no child at slot " + idx1);
  const idx2 = KEY_HASH >>> 5 & 31;
  const n2 = await fetchName(new Name(`/dclj/b/${hex(n2h)}`), "n2");
  const pageh = nodeChildHash(n2.content, idx2);
  log(
    `membership: root -> ${hex(n1h).slice(0, 8)} -> ${hex(n2h).slice(0, 8)} -> page` + (bytesEq(pageh, hexToBytes(entry.hash)) ? " [page referenced by cut parent]" : " [MISMATCH!]")
  );
  const total = performance.now() - t0;
  const row = document.createElement("tr");
  row.innerHTML = `<td>${runNo2}</td><td>${mode}</td><td>${counters.interests}</td><td>${counters.bytes.toLocaleString()}</td><td>${total.toFixed(0)}</td>`;
  $runs.querySelector("tbody").appendChild(row);
  log(
    `== run ${runNo2} (${mode}): ${counters.interests} Interests, ${counters.bytes.toLocaleString()} B, ${total.toFixed(0)} ms ==`
  );
  setStatus(`run ${runNo2} verified`, "ok");
  return { interests: counters.interests, bytes: counters.bytes, ms: total };
}
var runNo = 0;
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
  } catch (e2) {
    setStatus(`error: ${e2.message}`, "error");
    log(`ERROR ${e2.message}`);
    console.error(e2);
  } finally {
    $run.disabled = false;
  }
});
window.__dclj = { readOnce, connect, KEY, KEY_HASH, KEY_P };
var params = new URLSearchParams(location.search);
if (params.get("auto")) {
  connect().then(async () => {
    const runs = parseInt(params.get("auto"), 10) || 2;
    for (let i = 0; i < runs; i++) {
      runNo++;
      await readOnce(runNo, i === 0 ? "cold (empty CS)" : "warm (CS hits)");
      await new Promise((r) => setTimeout(r, 400));
    }
    window.__dclj.done = true;
  }).catch((e2) => {
    setStatus(`error: ${e2.message}`, "error");
    log(`ERROR ${e2.message}`);
  });
} else {
  connect().catch((e2) => {
    setStatus(`error: ${e2.message}`, "error");
    log(`ERROR ${e2.message}`);
  });
}
