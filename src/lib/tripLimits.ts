// How many flights a single saved trip can hold (round trip = 2).
// Matches the trip_legs.leg_order CHECK constraint (1..6).
export const MAX_TRIP_LEGS = 6

// Live flight search stays at 3 legs: each extra leg is another sequential
// SerpAPI call, and longer itineraries can be added manually.
export const MAX_SEARCH_LEGS = 3
