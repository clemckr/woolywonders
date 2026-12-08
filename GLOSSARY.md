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

### Patterns

**Pattern**:
Instructions for making one crocheted item, with its Notes and Resources; private to its user unless shared read-only.
_Avoid_: Recipe, tutorial

**Written Pattern**:
A Pattern written in the app as Steps, which can be followed in Focus mode.

**Section**:
An optional named group of consecutive Steps in a Written Pattern, e.g. "Body" or "Sleeve". It is worked as many times as the pieces it makes (Legs × 4), and can show up to three of the Pattern's image Resources.
_Avoid_: Part, chapter

**Step**:
One line of a Written Pattern, written in Abbreviations, and the unit Focus mode shows at a time.
_Avoid_: Row, round, line, instruction

**Abbreviation**:
A stitch or term from the Craft Yarn Council's standard crochet list (US terms), e.g. sc, dc, sl st.

**Author notes**:
What a Pattern's owner writes about it, seen by anyone it is shared with.

**My notes**:
A user's private remarks on a Pattern, one per user per Pattern, editable from the Pattern or any Project using it.
_Avoid_: Personal notes, project notes

**Alias**:
A name a Pattern gives to its own stitch, standing for a sequence of Abbreviations (or, failing that, declaring how many stitches it works and makes), used in its Steps like an Abbreviation.
_Avoid_: Special stitch, custom stitch

**Stitch count**:
How many stitches a Step leaves on the work, always worked out from the Step rather than written in it.
_Avoid_: Total

**Repeat**:
How many times in a row a single Step is worked, e.g. rounds 5 to 12 worked identically.

**Pattern Yarn**:
A yarn a Pattern calls for, described generically by a label such as A or MC, its weight and an optional color, which Steps refer to when changing color.
_Avoid_: Material, Yarn (which means a Brand's product line)

**PDF Pattern**:
A Pattern kept as an uploaded PDF instead of Steps; it can be read but not followed in Focus mode.
_Avoid_: Imported pattern (Import is reserved for Catalogs)

**Upload**:
Creating a PDF Pattern from a PDF file.

**Conversion**:
Turning a PDF Pattern into a draft Written Pattern, keeping the PDF as a Resource.

**Focus mode**:
Following a Written Pattern one Step at a time while crocheting, with a counter for the current Repeat and a free tally.

**Resource**:
A file (PDF or image) or a link (a website, a video) attached to a Pattern for reference.
_Avoid_: Attachment

**Shared Pattern**:
A Pattern its owner has made readable through a link, which other users can follow but not change.

**Project**:
Making something from one or more Patterns, each followed on its own (the same Pattern may appear more than once), with, later, the user's own Colorways chosen for each Pattern Yarn. Focus mode saves Progress only inside a Project; from a Pattern alone it runs as a draft.

**Progress**:
Where a user is in one Pattern of a Project: the current Step, Repeat, piece of its Section and tally, and whether that Pattern is done. It stays on the same Step when the Pattern is edited.
