export function formatMoney(amount) {
    const naira = amount/100;
    return '#' + naira.toLocaleString('en-NG', { minimumFractionDigits: amount % 100 === 0 ? 0 : 2 ,
        maximumFractionDigits: 2
    });
}

export function formatDate(dateString) {
    const date = new Date(dateString);
    return date.toLocaleDateString('en-NG', {
        year: 'numeric',
        month: 'long',
        day: 'numeric',
    });
}   

export function formatCountdown(dateString) {   
    const date = new Date(dateString);
    const targetDate = new Date(dataString);
    const diffInSeconds = Math.floor((targetDate - now) / 1000);

    if (diffInSeconds <= 0) {
        return 'Event has started';
    }

    const days = Math.floor(diffInSeconds / (3600 * 24));
    const hours = Math.floor((diffInSeconds % (3600 * 24)) / 3600);
    const minutes = Math.floor((diffInSeconds % 3600) / 60);
    const seconds = diffInSeconds % 60;

    return `${days}d ${hours}h ${minutes}m ${seconds}s`;        

}