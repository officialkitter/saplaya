import {
  Apple, Bean, Candy, Carrot, Coffee, Croissant, Drumstick, Egg, Fish, Flame,
  Leaf, LeafyGreen, LayoutGrid, Milk, Nut, Salad, Shrub, ShoppingBasket, Sprout, Sun, Wheat, type LucideIcon,
} from 'lucide-react';
import { navIcon, type NavIconComponent } from '@/components/ui/NavIcon';

/** Cooking oil and pantry goods get the Saplaya oil bottle. */
const OilBottle = navIcon('pantry');

/** Keyword (checked in order) to icon, so new categories still get a fitting picture. */
const RULES: [RegExp, LucideIcon | NavIconComponent][] = [
  [/oil|cooking|essential|pantry/, OilBottle],
  [/dried|dry/, Sun],
  [/flour|bak/, Croissant],
  [/grain|cereal|rice|maize/, Wheat],
  [/leafy|green/, LeafyGreen],
  [/herb/, Leaf],
  [/legume|bean|pulse|pea/, Bean],
  [/nut/, Nut],
  [/root|tuber/, Carrot],
  [/seed/, Sprout],
  [/spice|chil|pepper/, Flame],
  [/fruit|berr/, Apple],
  [/mushroom/, Shrub],
  [/dairy|milk/, Milk],
  [/egg/, Egg],
  [/fish|sea/, Fish],
  [/meat|poultry|chicken/, Drumstick],
  [/tea|coffee|drink|beverage/, Coffee],
  [/sugar|sweet|honey/, Candy],
  [/vegetable|veg/, Salad],
];

/** The icon for a product category; the empty name means "All products". */
export function categoryIcon(category: string): LucideIcon | NavIconComponent {
  const name = category.trim().toLowerCase();
  if (!name) return LayoutGrid;
  return RULES.find(([pattern]) => pattern.test(name))?.[1] ?? ShoppingBasket;
}
