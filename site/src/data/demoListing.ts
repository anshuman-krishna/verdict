// a product nobody sells, reviewed by nobody. every line here was written for the demo page

export const LISTING = {
  title: "Stovetop kettle, 1.7 litre, brushed steel",
  category: "Kitchen",
  claimedRating: 4.5,
};

export interface DemoReview {
  // days after the listing's first review of this product
  day: number;
  rating: number;
  text: string;
  unverified?: boolean;
}

export const ORDINARY: DemoReview[] = [
  { day: 0, rating: 5, text: "Boils enough for two mugs in about four minutes on gas. The kettle feels heavier than it looks." },
  { day: 2, rating: 4, text: "Good kettle. The whistle is loud, which my neighbours have mentioned." },
  { day: 3, rating: 5, text: "Replaced an electric one that died. Slower but I do not miss the plastic taste." },
  { day: 5, rating: 5, text: "Brushed finish hides fingerprints. Handle stays cool if you keep the flame under the base." },
  { day: 6, rating: 3, text: "Fine on gas, wobbles on my induction hob. Check the base size before you order this kettle." },
  { day: 8, rating: 5, text: "Pours without dribbling, which is all I wanted from a kettle." },
  { day: 9, rating: 5, text: "Took it camping twice. Bit of soot on the steel, came off with baking soda.", unverified: true },
  { day: 11, rating: 4, text: "Lid is stiff for the first week and then loosens up. No complaints since." },
  { day: 12, rating: 5, text: "My mother in law asked where I got it. That is the highest rating available in this house." },
  { day: 14, rating: 5, text: "1.7 litre is the honest capacity if you do not mind it spitting a little at the top." },
  { day: 15, rating: 2, text: "Whistle fell off after a month. Still boils water, so two stars." },
  { day: 17, rating: 5, text: "Solid steel all the way round. No plastic near the water." },
  { day: 18, rating: 5, text: "Second one we have bought, the first went to our son with his flat." },
  { day: 20, rating: 4, text: "Heats evenly. I wish the litre marks were on the inside as well." },
  { day: 21, rating: 5, text: "Arrived dented, seller sent another kettle in three days without asking for photos." },
  { day: 23, rating: 1, text: "Rust spots around the spout by week six. We have hard water but still." },
  { day: 24, rating: 5, text: "Looks right on the old range cooker. The brushed steel is closer to grey than silver." },
  { day: 26, rating: 5, text: "Quiet until it is not. Good for people who wander off while the water heats." },
  { day: 27, rating: 4, text: "Descaled it once with vinegar and it came up like new." },
  { day: 29, rating: 5, text: "Simple stovetop kettle, no lights, no app. Exactly the point." },
  { day: 30, rating: 5, text: "Handle folds down, so it fits our shallow cupboard." },
  { day: 32, rating: 3, text: "The kettle is good, the box smelled strongly of glue. Rinse it a few times first.", unverified: true },
  { day: 33, rating: 5, text: "Six people for tea in one go. Tight but it does it." },
  { day: 35, rating: 5, text: "Used daily since spring and the base has not warped." },
  { day: 36, rating: 4, text: "Spout is short, so aim matters with a narrow flask." },
  { day: 38, rating: 5, text: "Bought for the caravan. Survives being thrown in a locker with the pans." },
  { day: 39, rating: 5, text: "Weighs about the same as the cast iron one it replaced, half the price." },
  { day: 41, rating: 1, text: "Lid knob came loose and I burned my hand putting it back. Returned." },
  { day: 42, rating: 5, text: "Works on our ceramic hob, a minute or so slower than on the gas ring." },
  { day: 44, rating: 5, text: "The whistle has two notes. I had forgotten kettles could be charming." },
  { day: 45, rating: 4, text: "Steel marks if you use a scouring pad. Use a cloth." },
  { day: 47, rating: 5, text: "No leaks around the seam after four months, which is more than I can say for the last kettle." },
  { day: 48, rating: 5, text: "Fills through the spout if you are patient. Lid is easier.", unverified: true },
  { day: 50, rating: 5, text: "Gave one to my dad, who has opinions about kettles. He kept it." },
  { day: 51, rating: 3, text: "Average. Does the job, handle rattles when it is nearly boiling." },
  { day: 53, rating: 5, text: "Tea tastes like tea again." },
  { day: 54, rating: 5, text: "Bigger than the photos suggest, measure your burner. Ours is the large one and it fits." },
  { day: 56, rating: 4, text: "Would be five stars with a slightly longer cord on the lid chain." },
  { day: 57, rating: 5, text: "Left it to boil dry once, my fault. Discoloured inside but still sound." },
  { day: 59, rating: 5, text: "Comes with a leaflet in nine languages about how to boil water." },
  { day: 60, rating: 5, text: "Good weight, good pour, good price. The steel cleans easily." },
  { day: 62, rating: 4, text: "It is a kettle. It boils. I like it more than I expected to." },
];

const COPIED_ENDINGS = ["", "!!", " A+", " :)", " Thanks", " 10/10", " Wow"];

// one review sent fourteen times with the ending changed
export const COPIES: DemoReview[] = Array.from({ length: 14 }, (_, index) => ({
  day: 49,
  rating: 5,
  text: "Best kettle ever, amazing quality and super fast delivery, my whole family loves it, buy two you will not regret it" +
    COPIED_ENDINGS[index % COPIED_ENDINGS.length],
  unverified: index !== 0,
}));

// what the page sold before somebody changed its title
export const PHONE_CASE: DemoReview[] = [
  "Fits my phone perfectly and the buttons still click.",
  "Slim case, survived a drop onto concrete already.",
  "Clear back turned yellow after two months in my pocket.",
  "Wireless charging works through it without taking it off.",
  "Raised edge around the camera is a nice touch.",
  "Slippery. Pretty, but slippery.",
  "Magnet is weak, falls off my car mount on bumps.",
  "Exact cutouts, screen protector does not lift at the corners.",
  "Bought blue, got something nearer purple. Kept it.",
  "Grip texture on the sides is great for one handed typing.",
  "My third one, they last about a year each.",
  "Cheap, protective, looks fine. Phone still alive.",
].map((text, index) => ({ day: index * 3 - 60, rating: index % 4 === 2 ? 3 : 5, text }));

// a discount, which brings people in together for no worse reason than a discount
export const SALE: DemoReview[] = [
  "Picked this up in the sale and it is worth full price.",
  "Half price kettle, full size whistle.",
  "Bought two, one for the office kitchen.",
  "Steel is thicker than the one I had before.",
  "Sale price was the push I needed. Boils quickly on the big ring.",
  "Good stovetop kettle for a small kitchen, hangs on a hook.",
  "Came well packed. Handle needed tightening with a screwdriver.",
  "Decent, though the lid sticks when it is hot.",
  "Holds enough for a cafetiere and two mugs.",
  "Kettle does what it should. Whistle is shrill, dog hates it.",
  "Nice brushed look. Shows water marks if you do not dry it.",
  "Was going to buy electric, glad I went with this instead.",
].map((text, index) => ({ day: 34, rating: index === 7 ? 3 : index % 3 === 1 ? 4 : 5, text }));
