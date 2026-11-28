import { expect, test, vi } from "vitest";
import { VapidNotifier } from "../src/adapters/vapid";

function base64Url(value: ArrayBuffer): string {
  return btoa(String.fromCharCode(...new Uint8Array(value))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

async function rawPublicKey(key: CryptoKey): Promise<string> {
  const raw = await crypto.subtle.exportKey("raw", key);
  if (!(raw instanceof ArrayBuffer)) throw new Error("Expected a raw EC public key");
  return base64Url(raw);
}

test("VAPID adapter encrypts and signs a push using ephemeral test keys", async () => {
  const signing = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]);
  const browser = await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"]);
  if (!("privateKey" in signing) || !("publicKey" in browser)) throw new Error("Expected test key pairs");
  const jwk = await crypto.subtle.exportKey("jwk", signing.privateKey);
  if (jwk instanceof ArrayBuffer || !jwk.d) throw new Error("Expected an EC private JWK");
  const publicKey = await rawPublicKey(signing.publicKey);
  const notifier = new VapidNotifier({ publicKey, privateKey: jwk.d, subject: "mailto:push@example.test" });
  const subscription = {
    endpoint: "https://fcm.googleapis.com/fcm/send/test-browser",
    expirationTime: null,
    keys: {
      p256dh: await rawPublicKey(browser.publicKey),
      auth: base64Url(crypto.getRandomValues(new Uint8Array(16)).buffer),
    },
  };
  const message = { gameId: "test-game", title: "Sample match", kind: "your_turn" as const,
    turn: 1, deadline: Date.now() + 60_000, userId: "test-seat" };
  const canceled: number[] = [];
  const responseWithBody = (status: number) => new Response(new ReadableStream({
    start(controller) { controller.enqueue(new Uint8Array([1, 2, 3])); },
    cancel() { canceled.push(status); },
  }), { status });
  const outbound = vi.fn<typeof fetch>()
    .mockResolvedValueOnce(responseWithBody(201))
    .mockResolvedValueOnce(responseWithBody(410))
    .mockResolvedValueOnce(responseWithBody(500));
  vi.stubGlobal("fetch", outbound);
  try {
    expect(await notifier.send(subscription, message)).toBe("sent");
    expect(await notifier.send(subscription, message)).toBe("expired");
    await expect(notifier.send(subscription, message)).rejects.toThrow("Push service returned 500");
    expect(await notifier.send(subscription, { ...message, deadline: 0 })).toBe("disabled");
    expect(outbound).toHaveBeenCalledTimes(3);
    expect(canceled).toEqual([201, 410, 500]);
    const [endpoint, init] = outbound.mock.calls[0];
    expect(endpoint).toBe(subscription.endpoint);
    expect(init).toMatchObject({
      redirect: "manual", method: "post", headers: {
        authorization: expect.stringMatching(/^vapid t=[^.]+\.[^.]+\.[^,]+, k=/),
        "content-encoding": "aes128gcm",
      },
    });
    expect((init?.body as Uint8Array).byteLength).toBeGreaterThan(0);
  } finally {
    vi.unstubAllGlobals();
  }
});
