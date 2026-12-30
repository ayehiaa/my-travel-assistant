// How many flights a single saved trip can hold (round trip = 2).
// Matches the trip_legs.leg_order CHECK constraint (1..6).
export const MAX_TRIP_LEGS = 6

// Multi-city flight search: each leg is its own one-way search (run in
// parallel), so it can match the saved-trip limit.
export const MAX_SEARCH_LEGS = MAX_TRIP_LEGS
