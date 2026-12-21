# App estática (HTML + JS puros) servida pelo nginx.
FROM nginx:1.27-alpine

COPY docker/nginx.conf /etc/nginx/conf.d/default.conf
COPY docker/seguranca-cabecalhos.conf /etc/nginx/snippets/seguranca-cabecalhos.conf

COPY index.html /usr/share/nginx/html/
COPY css/    /usr/share/nginx/html/css/
COPY js/     /usr/share/nginx/html/js/
COPY lib/    /usr/share/nginx/html/lib/
COPY assets/ /usr/share/nginx/html/assets/

EXPOSE 80
