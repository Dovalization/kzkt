# Black Friday breaks the one thing you don't run

KZKT is a board where you assemble a system from typed blocks (app servers, caches, databases, queues, third-party APIs), connect them, and then run it. Turn the traffic up and you watch what saturates, what queues and what cascades.

This article asks it a plain question: will an ordinary online shop survive its Black Friday peak, and if not, what gives way first? We'll build the shop from an empty board, give it figures taken from public sources, turn the traffic up to the peak, and read what the board says, and how far to trust each answer.

Here is where we'll end up. Every service the shop runs can grow with load. What gives way first is the one service it does not run: the payment provider, at its default rate limit. The headline says nothing is wrong while nearly one order in five is refused. The shop's own retry makes each of those orders slower and saves none of them. On the default limit, checkout gives way on Black Friday once the shop's average edge traffic passes about 81,000 requests a second. The fix is not a deploy. It is a support ticket, and the provider asks for that ticket weeks in advance.

The design is beside this article as [`black-friday-sale.design.yaml`](black-friday-sale.design.yaml). Import it (Import, then Design file) and every figure below is one drag of the traffic slider away.

## The shop

![The shop at its average minute: shoppers, a CDN, a load balancer, the storefront with its catalogue cache, product database and cart store, then checkout, inventory, the payment provider and an order queue that feeds fulfilment.](../media/black-friday/s01-baseline-1x.jpg)

Shoppers reach a CDN. What the CDN cannot answer goes through a load balancer to the storefront API. The storefront reads the catalogue through a cache in front of a product database, keeps carts in a key-value store, and hands each order to a checkout service. Checkout reserves stock in an inventory table, charges the card at a payment provider, and puts the order on a queue for the fulfilment workers.

There are two kinds of traffic. Browsing is a read and nearly all of it. Checkout is a write, and it is rare: on Shopify's busiest minute of Black Friday 2024, about one edge request in 6,700 became an order. That comes from Shopify's published peak, $4.6 million of sales a minute, divided by its average cart of $108.56, against its peak of 284 million edge requests a minute ([sources](#sources)). That ratio decides the whole story, as we will see.

The board also flags two standing warnings, and neither changes what follows. Three components that hold state run a single replica: the orders database, the cart store and the order queue. And the checkout writes enter through the CDN, which cannot answer a write, so each one passes through to the storefront.

**What 1× means here.** 1× is the shop's average minute of the year, not its normal busy hour. Black Friday's peak minute is about 8.3 times that average. Shopify's $4.6 million peak minute sits against an average 2024 minute of about $556,000 (its $292 billion of 2024 sales spread over the year). That is a whole platform, so one shop's own spike is probably sharper. Treat 8.3× as a floor.

**The shop's size is the one figure no public source can give.** We'll use 100,000 edge requests a second on an average minute. The finding below is better read as a threshold than as a claim about this one shop: it tells you the size at which it applies to yours.

Every figure on the board says where it came from. A figure we take from a source reads "measured", with the source in the node's notes. A figure we choose reads "stated". A figure we leave alone reads "default".

![The payment provider's settings: a third-party API with one fixed replica and a rate limit of 100 requests a second, which reads "measured".](../media/black-friday/s02-payment-provider-rate-limit.jpg)

The payment provider is a third-party API on the board. It has no replicas to add and no autoscaling, because you cannot scale someone else's service. What you can say about it is its rate limit: it answers up to the limit and refuses the rest at once, with no queue.

At 1× the board says what you would hope: checkout takes about 450 ms at the median and 1.3 s at the 99th percentile, browsing about a millisecond. Read those two latencies as orders of magnitude. The board adds latencies along a path, and on a chain of three services its p99 runs up to 51% above a request-by-request simulation ([error table, `chain`](../reference/MODEL.md#92-the-error-table); [where the single-digit claim does not hold](../reference/MODEL.md#104-what-the-claim-of-a-single-digit-error-rests-on)). The p99 also rests on a payment-provider tail we have to choose: no provider publishes one.

## On defaults, it does not hold an ordinary day

A first version keeps every service at the registry's default of one replica. At 1× the product database runs at 130% of its capacity. A default describes a component, not your fleet, and a shop of this size runs more than one of everything.

So we do what a shop does before Black Friday. Everything it runs can now grow with load: the CDN, the load balancer, the storefront, the catalogue cache, and the product database's read replicas, up to the 15 that an Aurora cluster allows. After that the shop holds its average minute with nothing above 60%.

## What breaks first

![The headroom panel: holds to 6.5×, gives way at 6.75×. The payment provider refuses above its rate limit of 100 a second. Then the cart store at 8.5×, the load balancer at 9× and the storefront at 10×. Everything else holds past 16×.](../media/black-friday/s03-what-breaks-first-payment-6.75x.jpg)

"What breaks first?" names the payment provider, well short of the 8.3× peak. Stripe documents its live-mode default as 100 requests a second for each account. The shop sends 14.9 orders a second on an average minute, so it reaches 100 at 6.7× (100 ÷ 14.9). The panel steps in quarters, so it reads "holds to 6.5×, gives way at 6.75×".

**How far to trust 6.7×: about as far as the inputs.** What crosses the line is plain arithmetic on stated rates: orders per request, times traffic, against a published limit ([a stated rate limit](../reference/MODEL.md#18-a-stated-rate-limit)). The board's error table runs this exact case, a service with a limit of 100 a second offered 123, against a request-by-request simulation. The share of requests the board says fail agrees with it to within 0.13 of a percentage point ([error table, `rate-limit`](../reference/MODEL.md#92-the-error-table)). The real uncertainty is in the order ratio and the Black Friday multiple, and both come from one platform's figures.

There is one more reason to read 6.7× as late rather than early. Stripe counts requests per second, and 8.3× is the average of a peak minute. Some seconds inside that minute are busier than the average, so the real shop meets the limit before the minute's average does.

**That turns the shop's size into a threshold.** On the default limit, checkout gives way on Black Friday once the shop's average edge traffic passes about 81,000 requests a second (100 ÷ (0.000149 × 8.27)). Below that, the default limit holds through the peak.

We assume one call to the provider per order. An integration that creates a payment and then confirms it in a second call spends two of the 100. It gives way at about 3.4×, before the sale even peaks.

The next three to give way are the shop's own: the cart store at 8.5×, the load balancer at 9× and the storefront at 10×. Do not read those as "these hold to 8.5×". They rest on the registry's rule-of-thumb rates per replica, and no public source can tell you what one of your replicas serves. They are the three figures to measure next.

## At the peak, the headline says nothing is wrong

![At 8.25× the header reads 0.0% errors. On the board, checkout reads "Failing" and the payment provider reads "Rate limited": limit 100, 43% refused with a 429, 176 requests a second offered.](../media/black-friday/s04-black-friday-8.25x-headline-0-errors.jpg)

At 8.25× the header reports 0.0% errors. 8.25× is the slider's nearest step to the 8.3× peak. On the board, checkout reads "Failing" and the payment provider reads "Rate limited".

Both are right. The header counts every request, and orders are 0.015% of requests, so a fifth of them failing rounds to nothing ([the headline](../reference/MODEL.md#5-the-headline)). The latency-by-class rows in the traffic panel and the cards themselves are where an order's fate shows. Read them, not the header.

How many orders, exactly? Checkout sends 122.9 orders a second against a limit of 100, so at least 18.6% cannot be served. The board says 18.8%: the same arithmetic, plus the small error rate that checkout has at any traffic. Say "nearly a fifth of orders" and you are on safe ground.

## The shop's retry makes it worse

![Close-up of the Issues panel at 8.25×, with the finding on the Checkout → Payment provider edge open: retries into a rate limit. Retries on this edge go to a node that refuses above its rate limit, so each refused call that is retried spends the same limit again.](../media/black-friday/s05-retry-into-rate-limit.jpg)

The provider card says it is offered 176 requests a second, not 123. The difference is the shop's own retry. We give the payment call two attempts, and the board flags it: each refused call that is retried spends the same limit again.

That retry is the shop's choice, not the payment library's. Stripe's Node library retries a failed request once by default, but not a rate-limit refusal. It retries a 429 only when Stripe marks it as safe to retry, which Stripe does for a lock timeout, not for a rate limit. For a real rate limit, Stripe's advice is to retry on an exponential backoff schedule. We model a shop that wraps its payment call in a retry of its own, which is common and is the case worth seeing.

The retry does not save a single order. With it or without it, 18.8% of checkouts fail at 8.25×, because the provider answers 100 a second either way. What the retry does is make the failures slower: the median checkout goes from 447 ms without it to 634 ms with it, and the 99th percentile from 1.3 s to 1.8 s. Take the size of that cost loosely. For a retried call into a rate limit, the board's median reads about 15% high and its 99th percentile about 54% high against the simulation ([error table, `rate-limit-retried`](../reference/MODEL.md#92-the-error-table)). The direction holds: a retry that comes back at once into a full limit only adds wait.

## The fix is a support ticket

Stripe raises the limit on request, and asks for at least six weeks' notice for a large increase. So the question for the board is not "what do we deploy?" but "what do we ask for?"

At 16×, a generous margin over the 8.3× peak, the shop sends 238 orders a second. So we set the limit to 250 a second and ask the board again. Stripe also limits requests in flight, to 50 by default. The board does not model that limit, so check it by hand: at the provider's 380 ms, 250 orders a second keeps about 95 in flight on average, so ask for more than that too.

![After the limit is raised, at 8.25×: checkout back to about 450 ms at the median, no errors.](../media/black-friday/s06-limit-raised-8.25x.jpg)

With the raised limit, checkout is back to its 1× latency at the peak.

![The headroom panel after the raise: the payment provider and checkout hold past 16×. The cart store now goes first, at 8.5×.](../media/black-friday/s07-after-raise-what-breaks-first.jpg)

The payment provider now holds past 16×. What goes next is the cart store at 8.5×, just above the peak, and that rests on a rule-of-thumb rate. The board cannot tell you whether your cart store holds. It can tell you that it is the next thing to measure, and that the margin is thin.

![Failed checkouts and failed requests from 1× to 10×. On the default limit, checkout failures rise from 6.75× and reach 19% at the 8.3× peak. With the limit raised they stay near zero until 8.5×. Failed requests overall stay near zero until 8.5× in both.](../media/black-friday/checkout-failures-by-traffic.svg)

| Traffic | Checkouts failing, default limit | Checkouts failing, limit raised | All requests failing |
| ------: | -------------------------------: | ------------------------------: | -------------------: |
|      6× |                             0.1% |                            0.1% |                 0.0% |
|    6.5× |                             0.1% |                            0.1% |                 0.0% |
|   6.75× |                             0.8% |                            0.1% |                 0.0% |
|      7× |                             4.3% |                            0.1% |                 0.0% |
|      8× |                            16.3% |                            0.1% |                 0.0% |
|   8.25× |                            18.8% |                            0.1% |                 0.0% |
|    8.5× |                            21.6% |                            0.6% |                 0.1% |
|      9× |                            29.2% |                            6.1% |                 0.7% |
|     10× |                            36.3% |                           15.5% |                 3.4% |

Above 8.5× both checkout lines climb because the shop's own cart store and storefront give way, on rule-of-thumb figures. That part of the chart is reasoning, not sizing.

## What did not break: the door-buster rows

A sale concentrates orders on a few items, and inventory rows for those items are the classic hot key. We put inventory on DynamoDB, which documents "3,000 read units per second and 1,000 write units per second" for each partition (AWS developer guide). A reservation is a write. We give the table four partitions and a key skew of 0.8, which on the board sends 85% of reservations to the hottest partition: its fair quarter, plus 80% of the rest. At the peak that partition runs at 21%: 246 reservations a second, two items an order. A single door-buster item on its own key would need more than 500 orders a second to reach the per-key ceiling. That is a real risk for a bigger sale, but not for this one.

## How the board gets its numbers

The board does not simulate the shop. It computes every figure in closed form, node by node.

Each component is a set of parallel servers. A replica works on as many requests at once as its rate times its mean service time. How long a request waits depends on how busy those servers are, and the board takes the wait from the standard result for several servers in parallel (Erlang-C), scaled for how variable the arrivals and the work are (Kingman's approximation) ([congestion](../reference/MODEL.md#21-the-formula)). The payment provider needs none of that. A stated rate limit is not a queue: the provider answers up to 100 a second and refuses the rest at once, so its refusals are a subtraction ([§1.8](../reference/MODEL.md#18-a-stated-rate-limit)). Latencies then add along a request's path, which is where the chain error above comes from.

Retries need one more step. A retry adds load, more load raises the share refused, and more refusals mean more retries. The board does not guess where that ends. It solves the design, feeds the new load back in, and solves again until the load it assumed and the load it computed agree ([the fixed point](../reference/MODEL.md#4-propagation-and-the-fixed-point)). At the peak, 123 orders a second meet a limit of 100. Offered L requests, the provider refuses 1 − 100/L of them, and each refused first attempt comes back once. The one L that fits is 176, with 43% refused. That is the 176 on the card.

The board does not grade itself. An event simulation sends requests one at a time through small designs, on a clock, and measures how far the board's answer lands from it ([§9](../reference/MODEL.md#9-what-the-event-simulation-measures)). It is a test instrument: it measures the board's error and never stands in for the board. The rows this article cites, `chain`, `rate-limit` and `rate-limit-retried`, are its measurements ([§9.2](../reference/MODEL.md#92-the-error-table)). The simulation is a model too, so it is checked in turn, against the exact results for parallel servers ([§9.5](../reference/MODEL.md#95-the-congestion-formula-against-exact-mmc)).

## What the board does not model

The refusal count rests on arithmetic, and the board checks it against a simulation. Four things sit outside it:

- **Bursts.** A real rate limiter usually lets a short burst through above its rate. The board's limit has no burst, so over a few seconds a real provider may answer a little more than the board shows. Over a minute at the peak, it cannot answer more than its rate.
- **The limit on requests in flight.** Stripe has one, the board does not, and the arithmetic above stands in for it.
- **Backoff.** The board's retry comes back at once. A retry on a backoff schedule spreads the second attempts out, but while the limit stays full, it still spends the same limit.
- **Latency.** Every latency in this article carries the board's error on a chain of calls, and a retried call carries more. The error table says how much, row by row.

That is why the tool lists its errors. Every figure above came with how far to trust it, because the board publishes:

- an error table against a request-by-request simulation ([§9.2](../reference/MODEL.md#92-the-error-table));
- a statement of where its single-digit accuracy holds and where it does not ([§10.4](../reference/MODEL.md#104-what-the-claim-of-a-single-digit-error-rests-on));
- a list of known defects ([§8](../reference/MODEL.md#8-known-defects-and-open-decisions)).

A tool that hid those would have handed you a Black Friday latency figure to the millisecond. The first time you checked it against your own checkout, you would stop trusting the board, including the break point at 6.7×, which is the figure that matters.

## Sources

"Proxy" means a related figure, used with the caveat given. "None found" means the figure is our own choice, and the board shows it as stated.

| Figure                                                                                                        | Value                                             | Source                                                                                                                                                                                                                                                     | Date                          | Context                                                                                                                                                                                                                                                                  | Fit                |
| ------------------------------------------------------------------------------------------------------------- | ------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------ |
| Black Friday peak multiple                                                                                    | 8.27× the average minute                          | Peak sales per minute: [Shopify, BFCM 2024](https://www.shopify.com/news/bfcm-data-2024). 2024 sales of $292.28B: Shopify's FY2024 results, reported by [Digital Commerce 360](https://www.digitalcommerce360.com/2025/02/12/shopify-revenue-gmv-q4-fy24/) | 2 Dec 2024; 12 Feb 2025       | A platform's peak minute against its average minute. 2024 was a leap year: over 366 days the multiple is 8.29×                                                                                                                                                           | Proxy              |
| Orders per edge request                                                                                       | 0.0149%                                           | $4.6M a minute ÷ $108.56 average cart ([Shopify, BFCM 2024](https://www.shopify.com/news/bfcm-data-2024)) ÷ 284M edge requests a minute ([Shopify Engineering](https://shopify.engineering/bfcm-readiness-2025))                                           | 2 Dec 2024; 20 Nov 2025       | Assumes the peak sales minute and the peak request minute coincide                                                                                                                                                                                                       | Proxy              |
| CDN hit rate                                                                                                  | 0.72, at most                                     | 80M app-server requests against 284M a minute at the edge, BFCM 2024 ([Shopify Engineering](https://shopify.engineering/bfcm-readiness-2025))                                                                                                              | 20 Nov 2025                   | The post gives no unit for the 80M, and Shopify's newsroom says "more than 80 million", so 0.72 is an upper bound. A lower hit rate loads the load balancer and storefront more; it does not move the payment threshold. The edge also filters bots and serves redirects | Proxy              |
| Catalogue cache hit rate                                                                                      | 0.814                                             | Facebook's general-purpose memcached pool, ETC, Table 2 (Atikoglu et al., ["Workload Analysis of a Large-Scale Key-Value Store"](https://ranger.uta.edu/~sjiang/pubs/papers/atikoglu12-memcached.pdf), SIGMETRICS 2012)                                    | 2012                          | Facebook's other four pools ran 92.9–98.7%                                                                                                                                                                                                                               | Proxy              |
| Payment provider rate limit                                                                                   | 100 requests a second                             | [Stripe, rate limits](https://docs.stripe.com/rate-limits)                                                                                                                                                                                                 | Page undated, read Dec 2026   | Live mode, per account. Raised through support, with at least six weeks' notice for a large increase                                                                                                                                                                     | Direct             |
| Payment provider requests in flight                                                                           | 50                                                | [Stripe, rate limits](https://docs.stripe.com/rate-limits)                                                                                                                                                                                                 | Page undated, read Dec 2026   | Live-mode concurrency limit. The board does not model it                                                                                                                                                                                                                 | Direct             |
| Payment latency, median                                                                                       | 380 ms                                            | [Checkout.com, "What happens in 380 ms?"](https://www.checkout.com/blog/journey-payment-transaction)                                                                                                                                                       | 21 Oct 2024                   | Their average authorisation time, on their platform. An average sits above the median, so this errs slow                                                                                                                                                                 | Proxy              |
| Payment latency, 99th percentile                                                                              | 1,200 ms                                          | None found                                                                                                                                                                                                                                                 | —                             | Stripe advises sampling your own live calls                                                                                                                                                                                                                              | None found         |
| Client timeout                                                                                                | 80 s                                              | [stripe-node README](https://github.com/stripe/stripe-node)                                                                                                                                                                                                | Undated, read Dec 2026        | Library default                                                                                                                                                                                                                                                          | Direct             |
| Retry of a refused payment                                                                                    | Two attempts                                      | None: the shop's own policy                                                                                                                                                                                                                                | —                             | stripe-node retries a failed request once by default, but retries a 429 only when Stripe marks it safe to retry, which [Stripe's rate-limit page](https://docs.stripe.com/rate-limits) says is for lock timeouts. So the library does not retry a rate-limit refusal     | None found         |
| Threads per storefront and checkout replica                                                                   | 200                                               | Tomcat's default `maxThreads`: [Apache Tomcat 10.1, the HTTP connector](https://tomcat.apache.org/tomcat-10.1-doc/config/http.html)                                                                                                                        | 4 Dec 2026 (docs for 10.1.63) | Your stack may differ                                                                                                                                                                                                                                                    | Proxy              |
| Inventory capacity                                                                                            | 1,000 writes a second per partition, 4 partitions | [AWS, DynamoDB partition key design](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/bp-partition-key-design.html)                                                                                                                        | Undated, read Dec 2026        | Only reservations reach the table, so its capacity is the write limit                                                                                                                                                                                                    | Direct             |
| Product database read replicas                                                                                | Up to 15                                          | [AWS, Aurora overview](https://docs.aws.amazon.com/AmazonRDS/latest/AuroraUserGuide/Aurora.Overview.html); the same 15 bounds [Aurora Auto Scaling](https://docs.aws.amazon.com/AmazonRDS/latest/AuroraUserGuide/Aurora.Integrating.AutoScaling.html)      | Undated, read Dec 2026        | Each cluster can have up to 15 replicas. The rate per replica is the registry's default                                                                                                                                                                                  | Direct for the cap |
| Shop size                                                                                                     | 100,000 edge requests a second, average minute    | None found, by nature                                                                                                                                                                                                                                      | —                             | Read the 81,000 threshold instead                                                                                                                                                                                                                                        | None found         |
| Rate per replica for the storefront, cart store, product database, workers and queue; storefront service time | Registry defaults                                 | None found that fits                                                                                                                                                                                                                                       | —                             | Measure your own                                                                                                                                                                                                                                                         | None found         |
| Network to the provider; cart reads per page; items per order; key skew on inventory                          | 40 ms; 0.2; 2; 0.8                                | None found                                                                                                                                                                                                                                                 | —                             | Our choices                                                                                                                                                                                                                                                              | None found         |

The edges carry no notes, so this table is where the sources for the payment call (timeout, retry, network) live. On the board the timeout reads "measured" and the retry and the network read "stated", without a link.
