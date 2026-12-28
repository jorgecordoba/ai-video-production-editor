/** What every open page is told. The server around the services says how it reaches them. */
let send = () => undefined;
const setBroadcast = (fn) => { send = fn; };
const broadcast = (channel, payload) => send(channel, payload);

module.exports = { setBroadcast, broadcast };
