# CrestHaven: The Cosmic Anchor, Dungeon Bosses

`crest-bosses.js` shows CrestHaven's five dungeon bosses and Wick on a web page. Each one stands on a floating island as a black shape. Tap it to move in and see the real boss in 3D, with abilities, a fight, costumes and a pet.

```html
<div class="crest-bosses" data-start="warden"></div><script src="https://cdn.jsdelivr.net/gh/CrestHavenMC/crest-bosses@main/crest-bosses.js"></script>
```

`data-start` chooses who is shown first: matriarch, ignis, sovereign, thalassor, warden or wick.

At the bottom is a list of recent dungeon wins and pet drops. The CrestNews plugin writes it to `news.json` in the repository `CrestHavenMC/crest-news`. Until that file exists, the list is not shown. `data-news="off"` hides it.

An older design is on the branch `design-1`.
