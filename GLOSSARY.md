# Woolywonders

Helps crafters keep track of the yarn they own and the yarn they want to buy, so they know in store what they already have.

Terms are in English, the language of the code. The French UI uses their translations (Répertoire, Fil, Coloris, Pelote, Bain, Stock, Souhait).

## Language

### Describing yarn

**Directory**:
The Brands, Yarns and Colorways a user has recorded, whether or not they own any of them.
_Avoid_: References, Référentiel, Library, Collection, Index

**Brand**:
The maker whose name is printed on a yarn's label, e.g. Phildar.

**Yarn**:
A product line sold by a Brand, with a fixed composition, weight and length, e.g. Phil Coton 3.
_Avoid_: Reference, wool

**Colorway**:
One color in which a Yarn is sold, e.g. Phil Coton 3 in Ecru.
_Avoid_: Color, shade

**Color family**:
The broad color a Colorway belongs to, picked from a fixed list (blue, brown, multicolor…), used to sort and filter.
_Avoid_: Color

**Exact color**:
The precise shade of a Colorway, written as a hex code.
_Avoid_: Hex, color

### Owning yarn

**Stash**:
All the Skeins a user owns.
_Avoid_: Stock, inventory

**Skein**:
One physical ball or hank of a Colorway in the Stash.
_Avoid_: Stash item, ball

**Dye lot**:
The production batch printed on a Skein's label; Skeins of the same Colorway can differ in shade across dye lots.
_Avoid_: Lot

**Remaining**:
How much of a Skein is left, as a percentage from 100 down to 10.
_Avoid_: Level

**Used up**:
A Skein with nothing remaining; it leaves the Stash rather than being kept at 0 %.
_Avoid_: Depleted, empty

### Wanting yarn

**Wishlist**:
All the Wishes a user has.

**Wish**:
A Colorway the user wants to buy, with how many Skeins; at most one per Colorway.
_Avoid_: Wishlist item

**Buying a Wish**:
Turning a Wish into that many full Skeins in the Stash, from one Dye lot, which removes the Wish.

**Hook size**:
The crochet hook diameter, in millimetres, recommended on a Yarn's label.
_Avoid_: Needle size

**Color chip**:
A small mark showing a Colorway's Exact color, or its Color family when there is none.
_Avoid_: Swatch

### Catalog

**Catalog**:
A Brand's published range of Yarns and Colorways, shared by every user and read-only.
_Avoid_: Catalog brand

**Catalog Yarn**, **Catalog Colorway**:
A Yarn or Colorway as its Brand publishes it in a Catalog.

**Import**:
Adding a Catalog Yarn and chosen Catalog Colorways to the user's own Brand for that Catalog; the user's Brand, Yarn and Colorways stay linked to what they came from, so importing again adds to them.
_Avoid_: Copy
