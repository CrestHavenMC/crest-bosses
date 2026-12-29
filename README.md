# CrestHaven: The Cosmic Anchor, Dungeon Bosses

`crest-bosses.js` shows CrestHaven's sky islands on a web page: the five dungeon bosses and Wick in 3D, with their abilities, fights, defeats, costumes and pets. `ends0.js` to `ends4.js` hold the defeat scenes and are loaded only when they are needed, so keep them next to it.

```html
<div class="crest-bosses" data-start="warden"></div><script src="https://cdn.jsdelivr.net/gh/CrestHavenMC/crest-bosses@main/crest-bosses.js"></script>
```

`data-start` chooses who is shown first: matriarch, ignis, sovereign, thalassor, warden or wick.

Below the islands is a list of recent dungeon wins and pet drops. The CrestNews plugin writes it to `news.json` in the repository `CrestHavenMC/crest-news`. Until that file exists, the list is not shown. `data-news="off"` hides it.

The design before this one is on the branch `design-1`.
