// A card holds as many visits as its last tier asks for. Once it is full the
// next visit opens a new card, so there is always a reward left to earn.
// `tiers` is sorted by visits; `redeemed` holds "round:visits" keys.
// `ready` is how many of the visits already open their reward: fewer than
// `visits` when the café hands rewards over from the day after only. Those
// rewards sit in `pending` until then.
function progress(tiers, visits, redeemed = new Set(), ready = visits) {
  const size = tiers.at(-1)?.visits ?? 0
  if (!size)
    return { size: 0, round: 0, position: 0, card: [], available: [], pending: [], next: null }
  const round = visits ? Math.floor((visits - 1) / size) : 0
  const position = visits - round * size
  const available = []
  const pending = []
  for (let r = 0; r <= round; r++)
    for (const tier of tiers)
      if (tier.visits <= visits - r * size && !redeemed.has(r + ':' + tier.visits))
        (r * size + tier.visits <= ready ? available : pending).push({ round: r, visits: tier.visits, reward: tier.reward })
  const card = tiers.map((tier) => ({
    visits: tier.visits,
    reward: tier.reward,
    earned: tier.visits <= position,
    redeemed: redeemed.has(round + ':' + tier.visits),
  }))
  const ahead = tiers.find((tier) => tier.visits > position)
  const next = ahead
    ? { visits: ahead.visits, reward: ahead.reward, remaining: ahead.visits - position }
    : { visits: tiers[0].visits, reward: tiers[0].reward, remaining: tiers[0].visits, newCard: true }
  return { size, round, position, card, available, pending, next }
}

module.exports = { progress }
