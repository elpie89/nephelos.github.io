---
layout: page
title: Writing
permalink: /writing/
---

Older writing from my tech art years: shader experiments, pipeline tooling, and workflow notes. Kept online for reference.

{% for post in site.posts %}<span class="archivemono">{{ post.date | date_to_string }}</span> &raquo; [ {{ post.title }} ]({{ post.url }})  
{% endfor %}
