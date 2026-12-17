// Price catalogue in paise; the server is authoritative.
export const products = Object.freeze({
 seed:{title:'The Very Brave Seed',price:19900},
 moon:{title:'Milo and the Missing Moon',price:19900},
 garden:{title:'My Happy Garden',price:0},
 butterfly:{title:'Butterfly Color Party',price:9900},
 hunt:{title:'Little Nature Detective',price:29900},
 kindness:{title:'My Kindness Adventure',price:29900},
 numbers:{title:'Count, Draw & Grow',price:9900},
 writer:{title:'Once Upon My Story',price:29900},
 wordsearch:{title:'Garden Word Search',price:19900},
 maze:{title:'The Garden Maze',price:19900},
 shapes:{title:'My Shape Studio',price:9900},
 gratitude:{title:'My Little Gratitude Journal',price:29900},
 bundle:{title:'Complete Learning Bundle',price:39700}
});
export const formatPrice = id => products[id].price ? '₹'+products[id].price/100 : 'Free sample';
