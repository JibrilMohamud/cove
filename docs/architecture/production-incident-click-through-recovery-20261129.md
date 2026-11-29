# Customer click-through and cover-path recovery

2026-11-29. The bookstore cards use /edition/:id, which requests /api/fore/editions/:id/resolve. That route and /api/fore/products/:id/detail returned HTTP 451 despite the restored book detail path. The production front end also prefers /covers/:id.jpg (or .png) to its remote URL, but the serving deployment returns 404 for those static paths.

Cloudflare production owner version f5d7f40d-2519-484e-afc8-99a2e07e6c79, module SHA-256 1ec49b96b0ec016a413ae146dcb697cb4c73d0c46d7629a11a9f8cd2660a0287, inherited all 53 bindings. Rollback bd24aff3-a04e-4910-9cdd-76c0b4fe2ab9. Actual edition resolver reuses original handler, checks owner authorization before returning, filters alternate editions by authorized product ID. Product detail alias uses existing owner scope check.

```js
const editionMatch=request.method==="GET"&&path.match(/^\/api\/fore\/editions\/([A-Za-z0-9_-]{1,160})\/resolve$/);
      if(editionMatch){
        const territory=recoveryTerritory(request);
        if(!territory)return recoveryJson({error:"Storefront territory unavailable."},451);
        const response=await persistence_backend_worker_default.fetch(request,nativeBusinessEnv(env,env.LEGAL_AUTHORITY.getByName(PRODUCTION_OWNER_OBJECT2)),this.ctx);
        if(!response.ok)return response;
        const data=await response.json();
        const id=await recoveryProduct(env,String(data.publicProductId||data.productId||""));
        if(!id||!(await recoveryOwnerRows(env,territory,[id])).length)return recoveryJson({error:"Edition unavailable in this storefront."},451);
        if(Array.isArray(data.otherEditions)){
          const ids=[...new Set(data.otherEditions.map(e=>e.productId).filter(x=>typeof x==="string"&&/^prd_gutenberg_(?:[1-9][0-9]{0,9}|pgau_[a-z0-9_]{1,90})$/.test(x)))].slice(0,50);
          const authorized=new Set((await recoveryOwnerRows(env,territory,ids)).map(r=>r.productId));
          data.otherEditions=data.otherEditions.filter(e=>authorized.has(e.productId));
        }
        return recoveryJson(data);
      }
      const bookMatch=request.method==="GET"&&path.replace(/^\/api\/fore\/products\/([A-Za-z0-9_-]{1,160})\/detail$/,"/api/fore/books/$1/detail").match(/^\/api\/fore\/books\/([A-Za-z0-9_-]{1,160})(?:\/(detail|epub|download\/epub|preview\/epub))?$/);
```

Vercel project routing version 0f15a546-e238-4208-bb6a-8662abcd6132 was promoted: numeric cover paths redirect (302) to matching Gutenberg source cover URL. Regex ^/covers/([1-9][0-9]{0,8})\\.(?:jpg|png|jpeg|webp)$, destination https://www.gutenberg.org/cache/epub/$1/pg$1.cover.medium.jpg. This is a temporary presentation workaround, not restored bundled static assets; actual original artwork exists in repository for some titles. External cover delivery is not guaranteed; one direct source fetch returned 503 and another returned an image. Restore bundled cover artifacts in a normal frontend build before removing this route.

Live verification: first three edition resolutions, Declaration product and book detail all HTTP 200; /covers/1.jpg, /covers/10.jpg, /covers/100.jpg return expected 302s. No browser rendering, signed-in library, exhaustive image or release certification claimed. No D1 mutation or binding changes. Emergency changes still require typed-source reconciliation.
