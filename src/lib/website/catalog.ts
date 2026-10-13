export type ProductImage = {
    url: string;
    alt: string;
};

export type UUID = `${string}-${string}-${string}-${string}-${string}`;

export type StoreProduct = {
    id: UUID;
    slug: string;
    name: string;
    categories: string[];
    tags: string[];
    price: number;
    currency: string;
    imageUrl: string;
    imageAlt: string;
    images: ProductImage[];
    description: string;
    details: string[];
};

export type StoreCategory = {
    id: UUID;
    slug: string;
    name: string;
    description: string;
};

export const categoryIds = {
    joyas: "e31b2f60-1848-4d37-a614-7a6e00000001",
    anillos: "e31b2f60-1848-4d37-a614-7a6e00000002",
    collares: "e31b2f60-1848-4d37-a614-7a6e00000003",
    collaresDorados: "e31b2f60-1848-4d37-a614-7a6e00000004",
    pendientes: "e31b2f60-1848-4d37-a614-7a6e00000005",
    pulseras: "e31b2f60-1848-4d37-a614-7a6e00000006",
} as const;

// Categorías independientes; las relaciones se guardan en cada producto.
export const categories: StoreCategory[] = [
    {
        id: categoryIds.joyas,
        slug: "joyas",
        name: "Joyas",
        description:
            "Descubre joyas únicas para acompañarte cada día. Piezas con carácter, elaboradas para celebrar tu estilo.",
    },
    {
        id: categoryIds.anillos,
        slug: "anillos",
        name: "Anillos",
        description:
            "Anillos artesanales con formas orgánicas y detalles únicos, pensados para llevar solos o combinar.",
    },
    {
        id: categoryIds.collares,
        slug: "collares",
        name: "Collares",
        description:
            "Encuentra el collar que dará un toque especial a cualquier conjunto, desde diseños delicados hasta piezas protagonistas.",
    },
    {
        id: categoryIds.collaresDorados,
        slug: "collares-dorados",
        name: "Collares dorados",
        description:
            "Collares dorados con diseños especiales, acabados cuidados y detalles inspirados en la naturaleza.",
    },
    {
        id: categoryIds.pendientes,
        slug: "pendientes",
        name: "Pendientes",
        description:
            "Pendientes hechos para destacar: formas inspiradas en la naturaleza y acabados llenos de personalidad.",
    },
    {
        id: categoryIds.pulseras,
        slug: "pulseras",
        name: "Pulseras",
        description:
            "Piezas especiales para llevar solas o en combinación y dar un acabado personal a tu look.",
    },
];

export const productTagPages = [
    {
        slug: "new-in",
        tag: "new-in",
        name: "Novedades",
        description: "Conoce las últimas piezas que se incorporan a nuestra colección de joyas artesanales.",
    },
];

type ProductRecord = Omit<
    StoreProduct,
    "currency" | "images" | "details" | "description" | "tags"
> & {
    tags?: string[];
    description?: string;
    images?: ProductImage[];
    details?: string[];
};

const productRecords: ProductRecord[] = [
    {
        id: "c552f92e-6dc7-4f1b-bb82-34a5e0000001",
        slug: "verbena-ring",
        name: "Verbena Ring",
        categories: [categoryIds.joyas, categoryIds.anillos],
        tags: ["new-in"],
        price: 45,
        imageUrl:
            "https://images.unsplash.com/photo-1605100804763-247f67b3557e?auto=format&fit=crop&w=900&q=85",
        imageAlt: "Anillo dorado de diseño orgánico",
        description: "Un anillo de formas orgánicas que aporta un detalle especial a cualquier conjunto.",
        details: ["Diseño inspirado en formas naturales", "Para combinar o llevar como pieza protagonista"],
    },
    {
        id: "c552f92e-6dc7-4f1b-bb82-34a5e0000002",
        slug: "pez-necklace",
        name: "Pez",
        categories: [categoryIds.joyas, categoryIds.collares, categoryIds.collaresDorados],
        price: 43,
        imageUrl:
            "https://images.unsplash.com/photo-1599643478518-a784e5dc4c8f?auto=format&fit=crop&w=900&q=85",
        imageAlt: "Collar dorado con colgante",
        description: "Un collar con colgante para aportar un toque singular a tu día a día.",
    },
    {
        id: "c552f92e-6dc7-4f1b-bb82-34a5e0000003",
        slug: "pececitos-earrings",
        name: "Pececitos",
        categories: [categoryIds.joyas, categoryIds.pendientes],
        tags: ["new-in"],
        price: 40,
        imageUrl:
            "https://images.unsplash.com/photo-1611652022419-a9419f74343d?auto=format&fit=crop&w=900&q=85",
        imageAlt: "Pendientes dorados",
        description: "Pendientes con un diseño alegre y detalles que no pasan desapercibidos.",
    },
    {
        id: "c552f92e-6dc7-4f1b-bb82-34a5e0000004",
        slug: "tundra-ring",
        name: "Tundra Ring",
        categories: [categoryIds.joyas, categoryIds.anillos],
        price: 46,
        imageUrl:
            "https://images.unsplash.com/photo-1617038220319-276d3cfab638?auto=format&fit=crop&w=900&q=85",
        imageAlt: "Anillo dorado con piedra clara",
        description: "Un anillo de presencia escultórica con un detalle luminoso.",
    },
    {
        id: "c552f92e-6dc7-4f1b-bb82-34a5e0000005",
        slug: "la-raspa-necklace",
        name: "La Raspa",
        categories: [categoryIds.joyas, categoryIds.collares, categoryIds.collaresDorados],
        tags: ["new-in"],
        price: 48,
        imageUrl:
            "https://arenaroja.com/cdn/shop/files/pez-collar-laraspa.jpg?v=1785332634&width=900",
        imageAlt: "Collar artesanal de la colección La Raspa",
        description: "Una pieza artesanal con formas orgánicas y un carácter propio.",
    },
    {
        id: "c552f92e-6dc7-4f1b-bb82-34a5e0000006",
        slug: "olas-bracelet",
        name: "Olas",
        categories: [categoryIds.joyas, categoryIds.pulseras],
        price: 39,
        imageUrl:
            "https://images.unsplash.com/photo-1603561596112-0a132b757442?auto=format&fit=crop&w=900&q=85",
        imageAlt: "Joyas doradas inspiradas en formas naturales",
        description: "Una pieza de líneas fluidas inspirada en el movimiento del mar.",
    },
    {
        id: "c552f92e-6dc7-4f1b-bb82-34a5e0000007",
        slug: "flor-earrings",
        name: "Flor",
        categories: [categoryIds.joyas, categoryIds.pendientes],
        price: 42,
        imageUrl:
            "https://images.unsplash.com/photo-1611591437281-460bfbe1220a?auto=format&fit=crop&w=900&q=85",
        imageAlt: "Pendientes dorados con forma floral",
        description: "Un diseño floral para sumar un detalle delicado y especial.",
    },
    {
        id: "c552f92e-6dc7-4f1b-bb82-34a5e0000008",
        slug: "luna-necklace",
        name: "Luna",
        categories: [categoryIds.joyas, categoryIds.collares],
        price: 44,
        imageUrl:
            "https://images.unsplash.com/photo-1611652022419-a9419f74343d?auto=format&fit=crop&w=900&q=85",
        imageAlt: "Joya dorada de la colección Luna",
        description: "Una pieza luminosa, fácil de combinar y pensada para acompañarte siempre.",
    },
    {
        id: "c552f92e-6dc7-4f1b-bb82-34a5e0000009",
        slug: "bergamota-necklace",
        name: "Bergamota Necklace",
        categories: [categoryIds.joyas, categoryIds.collares, categoryIds.collaresDorados],
        tags: ["new-in"],
        price: 43,
        imageUrl:
            "https://arenaroja.com/cdn/shop/files/Collarflorcadena.jpg?v=1787232080&width=1200",
        imageAlt: "Bergamota Necklace, collar de la colección Flores en Otoño",
        description:
            "Un collar de la colección Flores en Otoño, con un diseño floral que aporta un toque especial a cualquier conjunto.",
        details: ["Colección Flores en Otoño", "Una pieza pensada para destacar por sí sola o combinarse con otros collares"],
        images: [
            {
                url: "https://arenaroja.com/cdn/shop/files/Collarflorcadena.jpg?v=1787232080&width=2048",
                alt: "Bergamota Necklace sobre fondo oscuro",
            },
            {
                url: "https://arenaroja.com/cdn/shop/files/FLORES_EN_OTONO_AR49903.jpg?v=1788175642&width=2048",
                alt: "Bergamota Necklace en detalle",
            },
            {
                url: "https://arenaroja.com/cdn/shop/files/FLORES_EN_OTONO_AR49887.jpg?v=1788175642&width=2048",
                alt: "Detalle del diseño floral del collar",
            },
            {
                url: "https://arenaroja.com/cdn/shop/files/FLORES_EN_OTONO_AR49881.jpg?v=1788175641&width=2048",
                alt: "Bergamota Necklace visto desde otro ángulo",
            },
            {
                url: "https://arenaroja.com/cdn/shop/files/FLORES_EN_OTONO_AR49883.jpg?v=1788175641&width=2048",
                alt: "Detalle de los acabados del collar",
            },
        ],
    },
];

export const products: StoreProduct[] = productRecords.map((product) => ({
    ...product,
    tags: product.tags ?? [],
    currency: "EUR",
    images: product.images ?? [{ url: product.imageUrl, alt: product.imageAlt }],
    description:
        product.description ??
        `Una pieza especial de la colección ${product.name}, diseñada para aportar un detalle único a tu estilo.`,
    details: product.details ?? [],
}));
