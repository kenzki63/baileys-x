import {
  generateWAMessage,
  generateWAMessageFromContent,
  getContentType,
} from "./Utils/index.js";
import { USyncQuery, USyncUser } from "./WAUSync/index.js";
import { jidDecode } from "./WABinary/index.js";
import { proto } from "../WAProto/index.js";
import { randomUUID } from "crypto";

const BOT_RENDERING_CONFIG_METADATA = Object.freeze({
  bloksVersioningId:
    "0903aa5f7f47de66789d5f4c86d3bd6e05e4bc3ff85e454a9f907d5ed7fef97c",
  pixelDensity: 2.75,
});

const normalizeJid = (jid) => {
  if (!jid || typeof jid !== "string") return jid;
  const decoded = jidDecode(jid);
  return decoded?.user && decoded?.server
    ? `${decoded.user}@${decoded.server}`
    : jid;
};

const jidNumber = (jid) =>
  String(jid || "")
    .split("@")[0]
    .split(":")[0]
    .replace(/[^0-9]/g, "");

export const getDevice = (id) => {
  if (!id || typeof id !== "string") return "unknown";
  if (/^3A.{18}$/.test(id)) return "ios";
  if (/^3E.{20}$/.test(id)) return "web";
  if (/^(.{21}|.{32})$/.test(id)) return "android";
  if (/^(3F|.{18}$)/.test(id)) return "desktop";
  return "unknown";
};

export const patchRichResponseMessage = (message) => {
  const wrap = (value) => {
    const rich =
      value?.botForwardedMessage?.message?.richResponseMessage ||
      value?.richResponseMessage;
    if (!rich) return value;
    rich.contextInfo = {
      ...rich.contextInfo,
      isForwarded: true,
      forwardOrigin: 4,
    };
    return value?.botForwardedMessage
      ? value
      : { botForwardedMessage: { message: value } };
  };
  if (message?.deviceSentMessage?.message) {
    message.deviceSentMessage.message = wrap(message.deviceSentMessage.message);
    return message;
  }
  return wrap(message);
};

export const patchConnectionConfig = (config = {}) => {
  const original = config.patchMessageBeforeSending;
  return {
    ...config,
    patchMessageBeforeSending: async (message, ...args) => {
      const patched =
        typeof original === "function"
          ? await original(message, ...args)
          : message;
      return Array.isArray(patched)
        ? patched.map((entry) => ({
            ...entry,
            message: patchRichResponseMessage(entry.message),
          }))
        : patchRichResponseMessage(patched);
    },
  };
};

export const buildRichMenuMessage = (content = {}) => {
  const header = content.header || {};
  const body = content.body || {};
  const footer = content.footer || {};
  const sections = [];
  const imagePrimitive = (image, inline = false, padding = 4) =>
    inline
      ? {
          __typename: "GenAIMarkdownTextUXPrimitive",
          text: "{{header}}.{{/header}}",
          inline_entities: [
            {
              __typename: "GenAITextInlineEntity",
              key: "header",
              metadata: {
                __typename: "GenAILatexItem",
                latex_expression: ".",
                font_height: 24,
                padding,
                latex_image: {
                  __typename: "GenAIMediaItem",
                  mime_type: image.mime_type || "image/png",
                  url: image.url,
                  url_fallback: image.url,
                  width: image.width || 500,
                  height: image.height || 500,
                  expiration_timestamp_ms: Date.now() + 86400000,
                },
              },
            },
          ],
        }
      : {
          __typename: "GenAIImagePrimitive",
          preview_image: {
            __typename: "GenAIMediaItem",
            mime_type: image.mime_type || "image/png",
            url: image.url,
          },
          full_image: {
            __typename: "GenAIMediaItem",
            mime_type: image.mime_type || "image/png",
            url: image.url,
          },
        };

  if (header.title)
    sections.push({
      __typename: "GenAIUnifiedResponseSection",
      view_model: {
        __typename: "GenAISingleLayoutViewModel",
        primitive: {
          __typename: "FOATextPrimitive",
          text: `# ${header.title}`,
        },
      },
    });
  if (header.image?.url)
    sections.push({
      __typename: "GenAIUnifiedResponseSection",
      view_model: {
        __typename: "GenAISingleLayoutViewModel",
        primitive: imagePrimitive(header.image, header.image.inline),
      },
    });

  const buttonCta = (button, index, cardIndex = "") => ({
    label:
      typeof button === "object" ? button.label || button.id || "" : button,
    state: "PENDING",
    kind: "OTHER",
    tool_call_id: `${cardIndex}${index}`,
    toast: {
      label:
        cardIndex === ""
          ? body.toast || ""
          : body.cards?.[Number(cardIndex)]?.toast || "",
      __typename: "GenAI3PExtWidgetToast",
    },
    __typename: "GenAI3PExtWidgetCTA",
  });

  if ((body.carousel || body.row) && body.cards?.length) {
    sections.push({
      __typename: "GenAIUnifiedResponseSection",
      view_model: {
        primitives: body.cards.map((card, cardIndex) => ({
          __typename: "GenAI3PExtWidgetPrimitive",
          header: {
            __typename: "GenAI3PExtWidgetStandardHeader",
            title: card.title || "",
          },
          body: {
            __typename: "GenAI3PExtCalendarEventList",
            ctas: (card.buttons || []).map((button, index) =>
              buttonCta(button, index, cardIndex),
            ),
            sections: [],
          },
        })),
        __typename: body.carousel
          ? "GenAIHScrollLayoutViewModel"
          : "GenAIActionRowLayoutViewModel",
      },
    });
  } else if (body.buttons?.length) {
    sections.push({
      __typename: "GenAIUnifiedResponseSection",
      view_model: {
        primitive: {
          __typename: "GenAI3PExtWidgetPrimitive",
          header: {
            __typename: "GenAI3PExtWidgetStandardHeader",
            title: body.title || "",
          },
          body: {
            __typename: "GenAI3PExtCalendarEventList",
            ctas: body.buttons.map((button, index) => buttonCta(button, index)),
            sections: [],
          },
        },
        __typename: "GenAISingleLayoutViewModel",
      },
    });
  }

  if (footer.text || footer.url || footer.image?.url) {
    const primitives = [
      {
        cta_text: footer.text || "Tg",
        cta_type: "OPEN_URL",
        cta_url: footer.url || "",
        __typename: "GenAIFooterActionPrimitive",
      },
    ];
    if (footer.image?.url)
      primitives.push(imagePrimitive(footer.image, true, -5));
    sections.push({
      view_model: { primitives, __typename: "GenAIActionRowLayoutViewModel" },
    });
  }

  const responseId = randomUUID();
  const richResponseMessage = proto.AIRichResponseMessage.create({
    messageType: proto.AIRichResponseMessageType.AI_RICH_RESPONSE_TYPE_STANDARD,
    submessages: [],
    unifiedResponse: {
      data: Buffer.from(JSON.stringify({ response_id: responseId, sections })),
    },
    contextInfo: {
      isForwarded: true,
      forwardingScore: 1,
      forwardOrigin: 4,
      ...(content.contextInfo || {}),
    },
  });

  return {
    ...(header.disclaimer
      ? {
          messageContextInfo: {
            botMetadata: {
              pluginMetadata: {},
              messageDisclaimerText: header.disclaimerText || " ",
              botRenderingConfigMetadata: BOT_RENDERING_CONFIG_METADATA,
            },
          },
        }
      : {
          messageContextInfo: {
            botMetadata: {
              pluginMetadata: {},
              botRenderingConfigMetadata: BOT_RENDERING_CONFIG_METADATA,
            },
          },
        }),
    botForwardedMessage: {
      message: {
        richResponseMessage,
      },
    },
  };
};

export const sendjson = async (sock, target, json = {}, config = {}) => {
  const msg = generateWAMessageFromContent(target, json, {
    userJid: sock.user?.id,
  });
  return sock.relayMessage(target, msg.message, {
    messageId: msg.key.id,
    ...config,
  });
};

export const richMenu = async (sock, target, content = {}, config = {}) => {
  const msg = generateWAMessageFromContent(
    target,
    buildRichMenuMessage(content),
    { userJid: sock.user?.id },
  );
  if (typeof sock.relayRichMessage === 'function') {
    const {
      renderRichResponse,
      forceRichEdit,
      persist,
      relayOptions,
      ...legacyRelayOptions
    } = config || {};

    return sock.relayRichMessage(target, msg, {
      renderRichResponse,
      forceRichEdit,
      persist: persist !== false,
      relayOptions: relayOptions || legacyRelayOptions,
    });
  }
  await sock.relayMessage(target, msg.message, {
    messageId: msg.key.id,
    ...config,
  });
  return msg;
};

export const sendDreadText = async (sock, jid, text, options = {}) => {
  const generated = generateWAMessageFromContent(
    jid,
    {
      extendedTextMessage: {
        text: String(text ?? ""),
        ...(options.mentions?.length
          ? { contextInfo: { mentionedJid: options.mentions } }
          : {}),
      },
    },
    { userJid: sock.user?.id },
  );
  await sock.relayMessage(jid, generated.message, {
    messageId: generated.key.id,
  });
  return generated;
};

export const pollMenu = async (
  sock,
  jid,
  name = "",
  pollOptions = [],
  _context = {},
  selectableCount = 1,
) => {
  const poll = await generateWAMessage(
    jid,
    {
      poll: {
        name,
        values: pollOptions.map((option) => option.vote),
        selectableCount,
      },
    },
    { userJid: sock.user?.id },
  );
  await sock.relayMessage(jid, poll.message, { messageId: poll.key.id });
  sock.tempPollStore ??= [];
  sock.tempPollStore.push({ id: poll.key.id, cmds: pollOptions });
  return poll;
};

export const makeFakeCommand = async (sock, message, text, chatUpdate) => {
  const recipient = message?.key?.remoteJid?.includes(":")
    ? `${message.key.remoteJid.split(":")[0]}@lid`
    : message.key.remoteJid;
  const fake = await generateWAMessageFromContent(
    recipient,
    { extendedTextMessage: { text: text || "" } },
    { userJid: sock.user?.id },
  );
  fake.key = {
    ...fake.key,
    fromMe: true,
    id: "INTERNAL-CMD",
    participant:
      chatUpdate?.[0]?.update?.pollUpdates?.[0]?.pollUpdateMessageKey
        ?.participant || "",
  };
  fake.pushName = message.pushName;
  return sock.ev.emit("messages.upsert", { messages: [fake], type: "append" });
};

export const getLidForJid = async (sock, jid) => {
  const normalized = normalizeJid(jid);
  if (
    !normalized ||
    normalized.endsWith("@lid") ||
    typeof sock.executeUSyncQuery !== "function"
  )
    return normalized?.endsWith("@lid") ? normalized : "";
  const result = await sock.executeUSyncQuery(
    new USyncQuery()
      .withContext("background")
      .withLIDProtocol()
      .withUser(new USyncUser().withId(normalized)),
  );
  return normalizeJid(
    result?.list?.find((entry) => entry?.lid || entry?.id === normalized)
      ?.lid || "",
  );
};

export const listKnownLids = async (sock, jid = sock.user?.id) => {
  const lids = new Set([normalizeJid(sock.user?.lid || "")].filter(Boolean));
  const normalized = normalizeJid(jid || "");
  if (normalized?.endsWith("@lid")) lids.add(normalized);
  if (normalized && typeof sock.executeUSyncQuery === "function") {
    const user = normalized.endsWith("@lid")
      ? new USyncUser().withLid(normalized)
      : new USyncUser().withId(normalized);
    const result = await sock.executeUSyncQuery(
      new USyncQuery()
        .withContext("background")
        .withLIDProtocol()
        .withUser(user),
    );
    for (const entry of result?.list || [])
      if (entry?.lid) lids.add(normalizeJid(entry.lid));
  }
  return [...lids];
};

export const revealViewOnce = async (
  sock,
  target,
  quotedOrMessage,
  options = {},
) => {
  const message =
    quotedOrMessage?.fakeObj?.message ||
    quotedOrMessage?.message ||
    quotedOrMessage?.extendedTextMessage?.contextInfo?.quotedMessage ||
    quotedOrMessage;
  if (!message || typeof message !== "object")
    throw new Error("No quoted view-once message found.");
  const type = getContentType(message);
  const inner = type ? message[type] : message;
  for (const key of ["imageMessage", "videoMessage", "audioMessage"]) {
    if (inner?.[key]?.viewOnce) inner[key].viewOnce = false;
    if (message?.[key]?.viewOnce) message[key].viewOnce = false;
  }
  return sock.relayMessage(target, message, options);
};

export const runCheckDevice = async ({ sock, msg, from, reply }) => {
  const ctx =
    msg?.message?.extendedTextMessage?.contextInfo ||
    msg?.msg?.contextInfo ||
    null;
  if (!ctx?.stanzaId || !ctx?.participant)
    return reply?.(
      "-(☘️) Reply to a user's recent message to reveal their device.",
    );
  const candidateIds = [
    ctx.stanzaId,
    msg?.key?.id,
    msg?.quoted?.id,
    msg?.message?.extendedTextMessage?.contextInfo?.stanzaId,
    msg?.msg?.key?.id,
  ].filter(Boolean);
  const device =
    candidateIds.map(getDevice).find((value) => value !== "unknown") ||
    "unknown";
  const pretty = {
    android: "A N D R O I D",
    ios: "I P H O N E",
    web: "W A - W E B",
    desktop: "D E S K T O P",
    unknown: "U N K N O W N",
  }[device];
  return sendDreadText(
    sock,
    from,
    `-(☘️) DEVICE CHECK\n@${jidNumber(ctx.participant)}\nDevice: *${pretty}*`,
    { mentions: [ctx.participant] },
  );
};

export const attachDreadFeatures = (sock) => {
  sock.tempPollStore ??= [];
  sock.decodeJid ??= normalizeJid;
  sock.generateWAMessage ??= generateWAMessage;
  sock.generateWAMessageFromContent ??= generateWAMessageFromContent;
  sock.sendjson ??= (target, json, config) =>
    sendjson(sock, target, json, config);
  sock.richMenu ??= (target, content, config) =>
    richMenu(sock, target, content, config);
  sock.pollMenu ??= (jid, name, options, context, count) =>
    pollMenu(sock, jid, name, options, context, count);
  sock.makeFakeCommand = (message, text, update) =>
    makeFakeCommand(sock, message, text, update);
  sock.getLidForJid = (jid) => getLidForJid(sock, jid);
  sock.listKnownLids = (jid) => listKnownLids(sock, jid);
  sock.revealViewOnce = (target, message, options) =>
    revealViewOnce(sock, target, message, options);
  sock.sendDreadText = (jid, text, options) =>
    sendDreadText(sock, jid, text, options);
  sock.runCheckDevice = (payload) => runCheckDevice({ sock, ...payload });
  return sock;
};

// These two names were part of the original Dread fork's public API. Keep
// them exported so command handlers and third-party extensions can migrate
// without changing their imports.
export { normalizeJid, jidNumber };
