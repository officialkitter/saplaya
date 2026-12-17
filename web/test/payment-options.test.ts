import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { buildPayOptions, maskPhone, networkForPhone, tanzanianLocal, type PaymentProviderOption } from '../src/lib/payment-options';

const snippe: PaymentProviderOption = { id: 'snippe', label: 'Mobile money', channels: ['mobile_money'], methods: [], currencies: ['TZS'], requires_phone: true };
const pesapal: PaymentProviderOption = { id: 'pesapal', label: 'Secure checkout', channels: ['mobile_money', 'cards'], methods: [], currencies: ['TZS'], requires_phone: true };
const stripe: PaymentProviderOption = { id: 'stripe', label: 'Cards', channels: ['cards', 'other'], methods: [], currencies: ['TZS', 'USD'], requires_phone: false };
const paypal: PaymentProviderOption = { id: 'paypal', label: 'PayPal', channels: ['cards', 'other'], methods: [], currencies: ['USD'], requires_phone: false };

test('with Snippe, each network is its own phone-prompt option, then cards, then cash', () => {
  const keys = buildPayOptions({ providers: [snippe, pesapal, stripe], currency: 'TZS', onlinePayment: true, cashOnDelivery: true }).map((o) => o.key);
  assert.deepEqual(keys, ['push:mpesa', 'push:airtel', 'push:mixx', 'push:halotel', 'card', 'cash']);
});

test('Pesapal alone gives one choice for mobile money and cards', () => {
  const options = buildPayOptions({ providers: [pesapal], currency: 'TZS', onlinePayment: true, cashOnDelivery: true });
  assert.deepEqual(options.map((o) => o.key), ['mobile_hosted', 'cash']);
  assert.equal(options[0].kind === 'mobile_hosted' && options[0].providerId, 'pesapal');
  assert.equal(options[0].label, 'Mobile money or card');
});

test('different mobile money and card providers stay separate choices', () => {
  const options = buildPayOptions({ providers: [pesapal, stripe], currency: 'TZS', onlinePayment: true, cashOnDelivery: true });
  assert.deepEqual(options.map((o) => o.key), ['mobile_hosted', 'card', 'cash']);
  assert.equal(options[1].kind === 'card' && options[1].providerId, 'stripe');
});

test('other currencies hide Tanzanian mobile money and show only what supports them', () => {
  const keys = buildPayOptions({ providers: [snippe, stripe, paypal], currency: 'USD', onlinePayment: true, cashOnDelivery: true }).map((o) => o.key);
  assert.deepEqual(keys, ['card', 'paypal', 'cash']);
  assert.deepEqual(buildPayOptions({ providers: [snippe], currency: 'TZS', onlinePayment: false, cashOnDelivery: true }).map((o) => o.key), ['cash']);
});

test('Tanzanian numbers are normalised and matched to their network', () => {
  assert.equal(tanzanianLocal('0754 123 456'), '754123456');
  assert.equal(tanzanianLocal('+255 712-345-678'), '712345678');
  assert.equal(tanzanianLocal('+254712345678'), null);
  assert.equal(networkForPhone('0754123456'), 'mpesa');
  assert.equal(networkForPhone('0684123456'), 'airtel');
  assert.equal(networkForPhone('0712345678'), 'mixx');
  assert.equal(networkForPhone('0621234567'), 'halotel');
  assert.equal(maskPhone('0754123456'), '075•••••56');
});
