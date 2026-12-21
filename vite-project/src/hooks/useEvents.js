export function useEvents({q, city, onlyAvailable, sort}) {
    const key = `events-${q}-${city}-${onlyAvailable}-${sort}`;
    const [results, setResults] = useState({key: null, events: []}, loading: false, error: null, failed: null);

    useEffect(() => {
        listEvents({q, city, onlyAvailable, sort})