import { getFlexicms } from '../src/lib/local-api';
import { seedJewelryProducts } from '../src/lib/commerce/seed-jewelry-products';

seedJewelryProducts(getFlexicms())
	.then((summary) => {
		console.log(JSON.stringify({ message: 'Catálogo de joyas cargado', price: '18,90 EUR', stockForNewVariants: 0, ...summary }, null, 2));
	})
	.catch((error: unknown) => {
		console.error(error);
		process.exitCode = 1;
	});
